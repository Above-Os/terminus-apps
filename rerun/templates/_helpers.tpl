{{- define "rerun.supabaseHost" -}}
{{- $settings := lookup "v1" "ConfigMap" (printf "supabase-%s" (.Values.bfl.username | default "")) "supabase-environment" | default dict -}}
{{- $url := get ($settings.data | default dict) "SUPABASE_PUBLIC_URL" | default "" -}}
{{- $url | default "localhost" | trimPrefix "https://" | trimSuffix "/" -}}
{{- end -}}

{{- define "rerun.clientKeys" -}}
{{- $env := .Values.olaresEnv | default dict -}}
SUPABASE_PUBLISHABLE_KEY: {{ get $env "SUPABASE_PUBLISHABLE_KEY" | b64enc | quote }}
SUPABASE_SECRET_KEY: {{ get $env "SUPABASE_SECRET_KEY" | b64enc | quote }}
{{- end -}}

{{- define "rerun.mailSettings" -}}
{{- range $name := list "MAIL_SERVER" "MAIL_PORT" "MAIL_USERNAME" "MAIL_PASSWORD" "MAIL_FROM" }}
{{ $name }}: {{ get ($.Values.olaresEnv | default dict) $name | default "" | toString | b64enc | quote }}
{{- end }}
{{- end -}}
