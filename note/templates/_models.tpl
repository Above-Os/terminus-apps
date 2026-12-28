{{- /*
note.modelMode: the mode a built-in model runs in, given (dict "root" $ "name" <workload>).
A model with only a cpu image is not a GPU consumer. A consumer's mode is the
one chosen for it at install (GPU.Types); an Olares that passes only the
app-wide GPU.Type is read the same way, and nvidia stands in for a local render.
*/ -}}
{{- define "note.modelMode" -}}
{{- $m := index .root.Values.builtinModels .name -}}
{{- if and (hasKey $m.images "cpu") (eq (len $m.images) 1) -}}
cpu
{{- else -}}
{{- $gpu := .root.Values.GPU | default dict -}}
{{- $mode := or (index ($gpu.Types | default dict) .name) $gpu.Type "nvidia" -}}
{{- if not (hasKey $m.images $mode) -}}
{{- fail (printf "builtinModels.%s has no image for GPU mode %q" .name $mode) -}}
{{- end -}}
{{- $mode -}}
{{- end -}}
{{- end -}}

{{- /* note.gpuMiB: 16Gi/16G/16384Mi/16384 as a bare MiB count. */ -}}
{{- define "note.gpuMiB" -}}
{{- $g := trim . -}}
{{- if hasSuffix "Gi" $g -}}{{- mul (int (trimSuffix "Gi" $g)) 1024 -}}
{{- else if hasSuffix "G" $g -}}{{- mul (int (trimSuffix "G" $g)) 1024 -}}
{{- else if hasSuffix "Mi" $g -}}{{- int (trimSuffix "Mi" $g) -}}
{{- else if hasSuffix "M" $g -}}{{- int (trimSuffix "M" $g) -}}
{{- else -}}{{- int $g -}}
{{- end -}}
{{- end -}}

{{- /* note.builtinModels: NOTE_BUILTIN_MODELS, the models above as the server reads them. */ -}}
{{- define "note.builtinModels" -}}
{{- $out := list -}}
{{- range $name := keys .Values.builtinModels | sortAlpha -}}
{{- $m := index $.Values.builtinModels $name -}}
{{- $out = append $out (dict "id" $m.id "name" $m.name "model" $m.model "supports" $m.supports "engine_port" 8000 "url" (printf "http://%s-svc:8090/v1" $name)) -}}
{{- end -}}
{{- toJson $out -}}
{{- end -}}

{{- /* note.modelPod: the pod template of one built-in model, given (dict "root" $ "name" <workload>). */ -}}
{{- define "note.modelPod" -}}
{{- $ := .root }}
{{- $name := .name }}
{{- $oe := $.Values.olaresEnv | default dict }}
{{- $hostBytes := 0 }}
{{- range $n := ($.Values.nodes | default list) }}
{{- $t := int (dig "memory" "total" 0 (fromJson (toJson $n))) }}
{{- if and (gt $t 0) (or (eq $hostBytes 0) (lt $t $hostBytes)) }}
{{- $hostBytes = $t }}
{{- end }}
{{- end }}
{{- $m := index $.Values.builtinModels $name }}
{{- $mode := include "note.modelMode" (dict "root" $ "name" $name) }}
{{- $gpu := ne $mode "cpu" }}
{{- with index ($m.modes | default dict) $mode }}
{{- $m = mustMergeOverwrite (deepCopy $m) . }}
{{- end }}
{{- $supports := list }}
{{- range $c := $m.supports }}{{- $supports = append $supports (printf "supports_%s" $c) }}{{- end }}
{{- $supports = join "," $supports }}
{{- $engineArgs := trim ($m.engineArgs | default "") }}
{{- /* The integrated GPU shares host memory: below 48Gi of it the aligner takes one span a call. */}}
{{- if and (eq $name "aligner") (eq $mode "intel") (eq $engineArgs "") (gt $hostBytes 0) (lt $hostBytes (mul 48 1073741824)) }}
{{- $engineArgs = "--align-batch off" }}
{{- end }}
{{- $image := index $m.images $mode }}
{{- /* Only the packaged Intel engines may start the group setup helper. */}}
{{- $setupRenderGroups := and (or (eq $mode "intel") (eq $mode "intel-gpu")) (regexMatch `^(docker\.io/)?beclab/audio-(qwen|nemotron)-ov([:@]|$)` $image) }}
metadata:
  labels:
    app: note-model
    note.model: {{ $name }}
spec:
  hostAliases:
    - ip: 127.0.0.1
      hostnames: [audio-engine]
  volumes:
    - name: hf-cache
      hostPath:
        path: {{ printf "%s/huggingface" $.Values.userspace.appCommon | quote }}
        type: DirectoryOrCreate
    # appCommon is one directory for the whole cluster: the weights are shared,
    # each installation keeps its own Model Console state.
    - name: run-state
      hostPath:
        path: {{ printf "%s/llm-init-run/%s-%s" $.Values.userspace.appCommon $.Release.Namespace $name | quote }}
        type: DirectoryOrCreate
    - name: wrappers
      configMap:
        name: note-model-wrappers
        defaultMode: 0555
    - name: scratch
      emptyDir: {}
    {{- if $m.shm }}
    - name: dshm
      emptyDir:
        medium: Memory
        sizeLimit: {{ $m.shm }}
    {{- end }}
  initContainers:
    # Only the model card survives a restart; llm-init derives the rest
    # again, and the engine must not start on the last run's sentinel.
    # Olares owns the directories at uid 1000 before this runs.
    - name: init-run-state
      image: docker.io/beclab/aboveos-busybox:1.37.0
      command:
        - sh
        - -c
        - |
          set -eu
          rm -f /run/llm-init/run_state_generation \
            /run/llm-init/model_download_finish /run/llm-init/model_path \
            /run/llm-init/extra_model_path /run/llm-init/engine_args \
            /run/llm-init/engine_restart /run/llm-init/engine_restart_state \
            /run/llm-init/progress_state.json /run/llm-init/wrappers/common.sh
      resources:
        requests: {cpu: 10m, memory: 16Mi}
        limits: {cpu: 100m, memory: 64Mi}
      volumeMounts:
        - name: run-state
          mountPath: /run/llm-init
  containers:
    - name: llm-init
      image: {{ $.Values.modelConsole.image }}
      imagePullPolicy: IfNotPresent
      env:
        - name: ENGINE_KIND
          value: audio
        - name: MODEL_NAME
          value: {{ $m.model | quote }}
        - name: MODEL_MODE
          value: audio
        - name: MODEL_SUPPORTS
          value: {{ $supports | quote }}
        - name: MODEL_SOURCE
          value: {{ $m.source | quote }}
        {{- with $oe.HF_ENDPOINT }}
        - name: HF_ENDPOINT
          value: {{ . | quote }}
        {{- end }}
        {{- with $oe.HF_TOKEN }}
        - name: HF_TOKEN
          value: {{ . | quote }}
        {{- end }}
        # The internal HF mirror does not proxy Xet.
        - name: HF_HUB_DISABLE_XET
          value: "1"
        - name: MAX_CONCURRENT_DOWNLOADS
          value: "1"
        - name: RUN_DIR
          value: /run/llm-init
        - name: PORT
          value: "8090"
        - name: LOG_LEVEL
          value: info
        - name: LOG_FORMAT
          value: json
      ports:
        - name: http
          containerPort: 8090
      # /livez, not the engine: llm-init holds /v1/* at 503 until the
      # engine is up, and Note reads that from /readyz itself.
      livenessProbe:
        httpGet:
          path: /livez
          port: 8090
        periodSeconds: 30
        timeoutSeconds: 5
      readinessProbe:
        httpGet:
          path: /livez
          port: 8090
        initialDelaySeconds: 3
        periodSeconds: 5
        timeoutSeconds: 3
      resources:
        requests: {cpu: 200m, memory: 256Mi}
        limits: {cpu: "1", memory: 4Gi}
      volumeMounts:
        - name: hf-cache
          mountPath: /cache/hf/hub
        - name: run-state
          mountPath: /run/llm-init
    - name: engine
      image: {{ $image }}
      imagePullPolicy: IfNotPresent
      {{- if $setupRenderGroups }}
      securityContext:
        runAsUser: 0
        allowPrivilegeEscalation: false
        capabilities:
          drop: ["ALL"]
          add: ["SETGID", "SETUID"]
      command: ["/usr/bin/python3", "-IS", "/wrappers/intel-render-groups.py"]
      {{- else }}
      command: ["/bin/sh", "/wrappers/engine.sh"]
      {{- end }}
      env:
        # The images declare no user; under the uid Olares gives this
        # application's pods there is no writable home but the scratch volume,
        # and no passwd entry, so getpass.getuser() (torch's cache directory)
        # must find the name in USER.
        - name: HOME
          value: /tmp
        - name: USER
          value: note
        - name: XDG_CACHE_HOME
          value: /tmp/.cache
        - name: ENGINE
          value: {{ $name }}
        - name: ENGINE_KIND
          value: audio
        - name: MODEL_NAME
          value: {{ $m.model | quote }}
        - name: MODEL_SOURCE
          value: {{ $m.source | quote }}
        - name: MODEL_SUPPORTS
          value: {{ $supports | quote }}
        - name: ENGINE_PORT
          value: "8000"
        - name: LOG_LEVEL
          value: info
        - name: WRAPPER_COMMON
          value: /run/llm-init/wrappers/common.sh
        - name: OLARES_GPU_MODE
          value: {{ $mode | quote }}
        {{- with $m.maxConcurrency }}
        - name: ENGINE_MAX_CONCURRENCY
          value: {{ . | quote }}
        {{- end }}
        {{- if $engineArgs }}
        - name: ENGINE_ARGS
          value: {{ $engineArgs | quote }}
        {{- end }}
        {{- if and (eq $name "asr") (eq $mode "nvidia") }}
        - name: VLLM_USE_V1
          value: "0"
        - name: VLLM_WORKER_MULTIPROC_METHOD
          value: spawn
        {{- end }}
        {{- if $gpu }}
        - name: REQUIRED_GPU_MEMORY
          value: {{ $m.requiredGPUMemory | quote }}
        - name: GPU_CORE_UTILIZATION_POLICY
          value: disable
        {{- end }}
        # Only the hub is mounted under /cache/hf; remote-code modules and the
        # OpenVINO compile caches the engines keep under HF_HOME need it writable.
        - name: HF_HOME
          value: /tmp/hf
        - name: HF_HUB_CACHE
          value: /cache/hf/hub
        - name: HUGGINGFACE_HUB_CACHE
          value: /cache/hf/hub
        {{- with $oe.HF_ENDPOINT }}
        - name: HF_ENDPOINT
          value: {{ . | quote }}
        {{- end }}
        {{- with $oe.HF_TOKEN }}
        - name: HF_TOKEN
          value: {{ . | quote }}
        {{- end }}
        - name: TZ
          value: Etc/UTC
      ports:
        - name: engine
          containerPort: 8000
      resources:
        {{- toYaml $m.resources | nindent 8 }}
      volumeMounts:
        - name: hf-cache
          mountPath: /cache/hf/hub
        - name: run-state
          mountPath: /run/llm-init
          readOnly: true
        - name: wrappers
          mountPath: /wrappers
          readOnly: true
        - name: scratch
          mountPath: /tmp
        {{- if $m.shm }}
        - name: dshm
          mountPath: /dev/shm
        {{- end }}
{{- end -}}
