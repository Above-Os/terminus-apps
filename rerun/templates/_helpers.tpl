{{- define "rerun.supabaseHost" -}}
{{- $settings := lookup "v1" "ConfigMap" (printf "supabase-%s" (.Values.bfl.username | default "")) "supabase-environment" | default dict -}}
{{- $url := get ($settings.data | default dict) "SUPABASE_PUBLIC_URL" | default "" -}}
{{- $url | default "localhost" | trimPrefix "https://" | trimSuffix "/" -}}
{{- end -}}

{{- define "rerun.clientKeys" -}}
{{- $source := lookup "v1" "Secret" (printf "supabase-%s" .Values.bfl.username) "rerun-supabase-client" | default dict -}}
{{- $keys := $source.data | default dict -}}
{{- if and (get $keys "anon") (get $keys "service_role") -}}
SUPABASE_PUBLISHABLE_KEY: {{ get $keys "anon" | quote }}
SUPABASE_SECRET_KEY: {{ get $keys "service_role" | quote }}
{{- end }}
{{- end -}}
