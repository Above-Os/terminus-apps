{{- define "simultranslate.tts" -}}
{{- $oe := merge (deepCopy (.Values.kokoro)) (pick (.Values.olaresEnv | default dict) "HF_ENDPOINT" "HF_TOKEN") -}}
{{- $gpuType := .Values.gpu | default "" -}}
{{- if not $gpuType -}}{{- if .Values.GPU -}}{{- $gpuType = .Values.GPU.Type | default "nvidia" -}}{{- else -}}{{- $gpuType = "nvidia" -}}{{- end -}}{{- end -}}
{{- $isIntel := or (eq $gpuType "intel") (eq $gpuType "intel-gpu") -}}
{{- $image := $oe.ENGINE_IMAGE | default (ternary "docker.io/beclab/audio-kokoro-xpu:v1.1.0" "docker.io/beclab/audio-kokoro:v1.1.1" $isIntel) -}}
{{- $engineArgs := trim ($oe.ENGINE_ARGS | default "") -}}
{{- if eq $engineArgs "" -}}{{- $engineArgs = ternary "--device xpu --voice af_maple --zh-voice zf_001" "--device cuda --voice af_maple --zh-voice zf_001" $isIntel -}}{{- end -}}
{{- $gpu := include "llmbase.gpuMiB" ($oe.REQUIRED_GPU_MEMORY | default "24000Mi") -}}
{{- $modelSource := $oe.MODEL_SOURCE -}}
{{- $modelMode := $oe.MODEL_MODE -}}
{{- $modelSupports := printf "supports_%s" $oe.MODEL_SUPPORTS -}}
{{- $logLevel := $oe.LOG_LEVEL | default "info" -}}
{{- $hfEndpoint := $oe.HF_ENDPOINT | default "" -}}
{{- $hfToken := $oe.HF_TOKEN | default "" -}}
{{- $clientDomain := first (splitList "," .Values.domain.simultranslatetencent) -}}
{{- $modelName := $oe.MODEL_NAME -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: tts-model
  namespace: '{{ .Release.Namespace }}'
  annotations:
    applications.app.bytetrade.io/gpu-inject: audio-kokoro
spec:
  replicas: {{ .Values.workloads.tts.replicaCount }}
  selector:
    matchLabels: {io.kompose.service: tts-engine}
  strategy: {type: Recreate}
  template:
    metadata:
      labels: {io.kompose.service: tts-engine}
    spec:
      enableServiceLinks: false
{{- if not $isIntel }}
      securityContext: {runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000}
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
        - name: prepare-data
          image: docker.io/beclab/aboveos-busybox:1.37.0
          command: [sh, -ec, 'mkdir -p /data && chown 1000:1000 /data']
          securityContext: {runAsUser: 0}
          resources:
            requests: {cpu: 10m, memory: 16Mi}
            limits: {cpu: 100m, memory: 64Mi}
          volumeMounts:
            - {name: data, mountPath: /data}
      containers:
        - name: audio-kokoro
          image: '{{ $image }}'
          imagePullPolicy: IfNotPresent
          command: [/bin/sh, /wrappers/kokoro.sh]
          env:
            - {name: ENGINE_KIND, value: audio}
            - {name: MODEL_NAME, value: '{{ $oe.MODEL_NAME | default "hexgrad/Kokoro-82M-v1.1-zh" }}'}
            - {name: MODEL_SOURCE, value: '{{ $oe.MODEL_SOURCE | default "hf://hexgrad/Kokoro-82M-v1.1-zh --revision 01e7505bd6a7a2ac4975463114c3a7650a9f7218" }}'}
            - {name: MODEL_SUPPORTS, value: supports_tts}
            - {name: ENGINE_PORT, value: '8000'}
            - {name: ENGINE_ARGS, value: {{ $engineArgs | quote }}}
            - {name: WRAPPER_COMMON, value: /run/llm-init/wrappers/common.sh}
            - {name: OLARES_GPU_MODE, value: {{ $gpuType | quote }}}
            - {name: REQUIRED_GPU_MEMORY, value: '{{ $oe.REQUIRED_GPU_MEMORY | default "24000Mi" }}'}
            - {name: GPU_CORE_UTILIZATION_POLICY, value: disable}
            - {name: HF_HOME, value: /cache/hf}
            - {name: HF_HUB_CACHE, value: /cache/hf/hub}
            - {name: HUGGINGFACE_HUB_CACHE, value: /cache/hf/hub}
            - {name: PYTHONUNBUFFERED, value: '1'}
          ports:
            - {name: http, containerPort: 8000}
          readinessProbe:
            httpGet: {path: /v1/models, port: 8000}
            initialDelaySeconds: 3
            periodSeconds: 5
            timeoutSeconds: 3
          volumeMounts:
            - {name: data, mountPath: /tmp}
            - {name: hf-cache, mountPath: /cache/hf/hub}
            - {name: run-state, mountPath: /run/llm-init, readOnly: true}
            - {name: wrappers, mountPath: /wrappers, readOnly: true}
{{- if $isIntel }}
            - {name: dri, mountPath: /dev/dri}
            - {name: drm, mountPath: /sys/class/drm, readOnly: true}
            - {name: dshm, mountPath: /dev/shm}
{{- end }}
          resources:
            requests:
              cpu: 500m
              memory: 1Gi
{{- if and (not $isIntel) (ne $gpuType "nvidia-gb10") }}
              nvidia.com/gpumem: {{ $gpu }}
{{- end }}
            limits:
              cpu: '4'
              memory: {{ ternary "8Gi" "4Gi" $isIntel }}
{{- if and (not $isIntel) (ne $gpuType "nvidia-gb10") }}
              nvidia.com/gpumem: {{ $gpu }}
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
{{- if $hfEndpoint }}
            - name: HF_ENDPOINT
              value: "{{ $hfEndpoint }}"
{{- end }}
{{- if $hfToken }}
            - name: HF_TOKEN
              value: "{{ $hfToken }}"
{{- end }}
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
      volumes:
        - name: data
          hostPath: {path: '{{ .Values.userspace.appData }}/tts', type: DirectoryOrCreate}
        - name: hf-cache
          hostPath: {path: '{{ .Values.userspace.appCommon }}/huggingface', type: DirectoryOrCreate}
        - name: run-state
          hostPath: {path: '{{ printf "%s/llm-init-run/%s/tts/%s" .Values.userspace.appCommon .Release.Name $gpuType }}', type: DirectoryOrCreate}
        - name: wrappers
          configMap: {name: tts-wrappers, defaultMode: 0555}
{{- if $isIntel }}
        - name: dri
          hostPath: {path: /dev/dri, type: Directory}
        - name: drm
          hostPath: {path: /sys/class/drm, type: Directory}
        - name: dshm
          emptyDir: {medium: Memory, sizeLimit: 2Gi}
{{- end }}
{{- end -}}
