{{- define "searxng.engineFlags" -}}
disabled: {{ . }}
{{- if not . }}
inactive: false
{{- end }}
{{- end }}
