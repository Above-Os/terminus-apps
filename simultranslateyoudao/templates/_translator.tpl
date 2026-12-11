{{- define "simultranslate.translator" -}}
{{- $oe := merge (deepCopy (.Values.translator)) (pick (.Values.olaresEnv | default dict) "HF_ENDPOINT" "HF_TOKEN") -}}
{{- $gpuType := .Values.gpu | default "" -}}
{{- if not $gpuType -}}{{- if .Values.GPU -}}{{- $gpuType = .Values.GPU.Type | default "nvidia" -}}{{- else -}}{{- $gpuType = "nvidia" -}}{{- end -}}{{- end -}}
{{- $isIntel := or (eq $gpuType "intel") (eq $gpuType "intel-gpu") -}}
{{- $engineImage := $oe.ENGINE_IMAGE | default (ternary "docker.io/beclab/audio-s2st-youdao-intel:v1.1.3" "docker.io/beclab/audio-s2st-youdao:v1.1.3" $isIntel) -}}
{{- $modelName := $oe.MODEL_NAME | default "" -}}
{{- $modelSource := $oe.MODEL_SOURCE | default "" -}}
{{- $gpuRaw := $oe.REQUIRED_GPU_MEMORY | default "24000Mi" -}}
{{- $gpuMiB := include "llmbase.gpuMiB" $gpuRaw -}}
{{- $unified := eq $gpuType "nvidia-gb10" -}}
{{- $memRequest := ternary "24Gi" ($oe.MEMORY_REQUEST | default "8Gi") $unified -}}
{{- $memLimit := ternary "48Gi" ($oe.MEMORY_LIMIT | default "40Gi") $unified -}}
{{- if $isIntel -}}{{- $memRequest = "4Gi" -}}{{- $memLimit = "40Gi" -}}{{- end -}}
{{- $engineArgs := trim ($oe.ENGINE_ARGS | default "") -}}
{{- if eq $engineArgs "" -}}
{{- $engineArgs = "--cache-dir /data/s2st --translation-model /data/s2st/assets/T3PO_GGUF/Confucius4-T3PO-Q5_K_M.gguf --translation-metadata /data/s2st/assets/T3PO_meta --recognition-model /data/s2st/assets/R2T2_meta --vad-model /data/s2st/assets/VAD/Stream-VAD --cache-reuse 128" -}}
{{- $engineArgs = printf "%s %s" $engineArgs (ternary "--recognition-ir /data/s2st/cache/r2t2-openvino" "--asr-kv-cache-mib 1152" $isIntel) -}}
{{- end -}}
{{- $cname := "audio-s2st-youdao" -}}
{{- $modelSource := $oe.MODEL_SOURCE -}}
{{- $modelMode := $oe.MODEL_MODE -}}
{{- $modelSupports := printf "supports_%s" $oe.MODEL_SUPPORTS -}}
{{- $logLevel := $oe.LOG_LEVEL | default "info" -}}
{{- $hfEndpoint := $oe.HF_ENDPOINT | default "" -}}
{{- $hfToken := $oe.HF_TOKEN | default "" -}}
{{- $clientDomain := first (splitList "," .Values.domain.simultranslateyoudao) -}}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: translator-model
  namespace: '{{ .Release.Namespace }}'
  labels: {io.kompose.service: translator-engine}
  annotations:
    audio.bytetrade.io/model: {{ $modelName | quote }}
    audio.bytetrade.io/supports: "supports_audio_s2s"
    applications.app.bytetrade.io/gpu-inject: {{ $cname | quote }}
spec:
  replicas: {{ .Values.workloads.translator.replicaCount }}
  selector: {matchLabels: {io.kompose.service: translator-engine}}
  strategy: {type: Recreate}
  template:
    metadata:
      labels: {io.kompose.network/chrome-default: "true", io.kompose.service: translator-engine}
    spec:
      enableServiceLinks: false
      restartPolicy: Always
      volumes:
        - name: hf-cache
          hostPath: {path: "{{ .Values.userspace.appCommon }}/huggingface", type: DirectoryOrCreate}
        - name: data
          hostPath: {path: "{{ .Values.userspace.appData }}/translator", type: DirectoryOrCreate}
        - name: run-state
          hostPath: {path: "{{ printf "%s/llm-init-run/%s/translator" .Values.userspace.appCommon .Release.Name }}", type: DirectoryOrCreate}
        - name: wrappers
          configMap: {name: translator-wrappers, defaultMode: 0555}
{{- if $isIntel }}
        - name: dri
          hostPath: {path: /dev/dri, type: Directory}
        - name: drm
          hostPath: {path: /sys/class/drm, type: Directory}
        - name: dshm
          emptyDir: {medium: Memory, sizeLimit: 2Gi}
{{- end }}
      hostAliases:
        - ip: "127.0.0.1"
          hostnames: [audio-engine]
      initContainers:
        - name: init-chown
          resources:
            requests: {cpu: 10m, memory: 16Mi}
            limits: {cpu: 100m, memory: 64Mi}
          image: docker.io/beclab/aboveos-busybox:1.37.0
          command:
            - sh
            - -c
            - "mkdir -p /cache/hf/hub/.locks && chown 1000:1000 /cache/hf/hub /cache/hf/hub/.locks && chown -R 1000:1000 /run/llm-init"
          volumeMounts:
            - name: hf-cache
              mountPath: /cache/hf/hub
            - name: run-state
              mountPath: /run/llm-init
          securityContext:
            runAsUser: 0
        - name: init-data
          image: docker.io/beclab/aboveos-busybox:1.37.0
          command: ["sh", "-ec", "mkdir -p /data/s2st && chown 1000:1000 /data /data/s2st"]
          securityContext: {runAsUser: 0}
          volumeMounts: [{name: data, mountPath: /data}]
          resources:
            requests: {cpu: 10m, memory: 16Mi}
            limits: {cpu: 100m, memory: 64Mi}
      containers:
        - name: {{ $cname }}
{{- if not $isIntel }}
          securityContext: {runAsUser: 1000, runAsGroup: 1000, runAsNonRoot: true}
{{- end }}
          image: {{ $engineImage | quote }}
          imagePullPolicy: IfNotPresent
          command: ["/bin/sh", "/wrappers/s2st.sh"]
          env:
            - {name: ENGINE_KIND, value: audio}
            - {name: MODEL_NAME, value: {{ $modelName | quote }}}
            - {name: MODEL_SOURCE, value: {{ $modelSource | quote }}}
            - {name: MODEL_SUPPORTS, value: "supports_audio_s2s"}
            - {name: ENGINE_PORT, value: "8000"}
            - {name: ENGINE_ARGS, value: {{ $engineArgs | quote }}}
            - {name: LOG_LEVEL, value: {{ $oe.LOG_LEVEL | default "info" | quote }}}
            - {name: WRAPPER_COMMON, value: /run/llm-init/wrappers/common.sh}
            - {name: OLARES_GPU_MODE, value: {{ $gpuType | quote }}}
            - {name: REQUIRED_GPU_MEMORY, value: {{ $gpuRaw | quote }}}
            - {name: HF_HOME, value: /cache/hf}
            - {name: HF_HUB_CACHE, value: /cache/hf/hub}
            - {name: HUGGINGFACE_HUB_CACHE, value: /cache/hf/hub}
            - {name: TZ, value: Etc/UTC}
            - {name: PUID, value: "1000"}
            - {name: PGID, value: "1000"}
            - {name: GPU_CORE_UTILIZATION_POLICY, value: {{ $oe.GPU_CORE_UTILIZATION_POLICY | default "disable" | quote }}}
          ports: [{name: http, containerPort: 8000}]
          volumeMounts:
            - {name: hf-cache, mountPath: /cache/hf/hub}
            - {name: data, mountPath: /data}
            - {name: run-state, mountPath: /run/llm-init, readOnly: true}
            - {name: wrappers, mountPath: /wrappers, readOnly: true}
{{- if $isIntel }}
            - {name: dri, mountPath: /dev/dri}
            - {name: drm, mountPath: /sys/class/drm, readOnly: true}
            - {name: dshm, mountPath: /dev/shm}
{{- end }}
          resources:
            requests:
              cpu: {{ $oe.CPU_REQUEST | default "2" | quote }}
              memory: {{ $memRequest | quote }}
{{- if and (not $unified) (not $isIntel) }}
              nvidia.com/gpumem: {{ $gpuMiB }}
{{- end }}
            limits:
              cpu: {{ $oe.CPU_LIMIT | default "16" | quote }}
              memory: {{ $memLimit | quote }}
{{- if and (not $unified) (not $isIntel) }}
              nvidia.com/gpumem: {{ $gpuMiB }}
{{- end }}
        - name: llm-init
          image: docker.io/beclab/llm-init:v1.7.29
          imagePullPolicy: IfNotPresent
          env:
            - name: ENGINE_KIND
              value: "audio"
            - name: MODEL_NAME
              value: "{{ $modelName }}"
            - name: MODEL_MODE
              value: "{{ $modelMode }}"
            - name: MODEL_SUPPORTS
              value: "{{ $modelSupports }}"
            - name: MODEL_SOURCE
              value: "{{ $modelSource }}"
            - name: HF_HUB_DISABLE_XET
              value: "1"
            - name: MAX_CONCURRENT_DOWNLOADS
              value: "1"
            - name: RUN_DIR
              value: /run/llm-init
            - name: PORT
              value: "8090"
            - name: LOG_LEVEL
              value: "{{ $logLevel }}"
            - name: LOG_FORMAT
              value: json
            - name: APP_URL
              value: "https://{{ $clientDomain }}"
{{- if $hfEndpoint }}
            - name: HF_ENDPOINT
              value: "{{ $hfEndpoint }}"
{{- end }}
{{- if $hfToken }}
            - name: HF_TOKEN
              value: "{{ $hfToken }}"
{{- end }}
          ports:
            - name: console
              containerPort: 8090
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
            failureThreshold: 3
          volumeMounts:
            - name: hf-cache
              mountPath: /cache/hf/hub
            - name: run-state
              mountPath: /run/llm-init
          resources:
            requests:
              cpu: 200m
              memory: 256Mi
            limits:
              cpu: "1"
              memory: 4Gi
{{- end -}}
