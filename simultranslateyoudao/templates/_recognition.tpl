{{- define "simultranslate.recognitionPreparation" -}}
name: prepare-recognition
image: docker.io/beclab/audio-qwen-ov:deps-d0340c886079
securityContext: {runAsUser: 1000, runAsGroup: 1000, runAsNonRoot: true, allowPrivilegeEscalation: false, capabilities: {drop: ["ALL"]}}
command: [/bin/sh, /wrappers/prepare-recognition.sh]
env:
  - {name: HOME, value: /tmp}
  - {name: HF_HUB_OFFLINE, value: "1"}
volumeMounts:
  - {name: hf-cache, mountPath: /cache/hf/hub, readOnly: true}
  - {name: data, mountPath: /data}
  - {name: wrappers, mountPath: /wrappers, readOnly: true}
resources:
  requests: {cpu: "2", memory: 4Gi}
  limits: {cpu: "8", memory: 32Gi}
{{- end -}}
