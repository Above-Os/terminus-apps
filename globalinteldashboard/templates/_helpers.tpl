{{/*
Return a stored key from the worldmonitor-internal Secret, or mint a new one.
Rotating: delete the Secret and upgrade; the anonymous browser sessions signed
with the old WM_SESSION_SECRET become invalid.
*/}}
{{- define "worldmonitor.internalSecret" -}}
{{- $root := index . 0 -}}
{{- $key := index . 1 -}}
{{- $existing := lookup "v1" "Secret" $root.Release.Namespace "worldmonitor-internal" -}}
{{- if and $existing $existing.data (index $existing.data $key) -}}
{{- index $existing.data $key | b64dec -}}
{{- else -}}
{{- randAlphaNum 64 -}}
{{- end -}}
{{- end -}}