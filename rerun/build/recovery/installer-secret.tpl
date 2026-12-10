
{{- $installer := lookup "v1" "Secret" .Release.Namespace "rerun-installer" | default dict }}
{{- $data := $installer.data | default dict }}
{{- if and $data (or (empty (get $data "INSTALLATION_SECRET")) (ne (get $data "LEGACY_IMPORT") ("yes" | b64enc))) }}
{{- fail "Recovery requires the existing installer identity from a legacy upgrade." }}
{{- end }}
{{- if and $data (ne (get $data "SUPABASE_SECRET_KEY") (get (.Values.olaresEnv | default dict) "SUPABASE_SECRET_KEY" | b64enc)) }}
{{- fail "Keep the original project credentials." }}
{{- end }}
---
apiVersion: v1
kind: Secret
metadata:
  name: rerun-installer
  namespace: {{ .Release.Namespace }}
type: Opaque
data:
{{ toYaml $data | indent 2 }}
