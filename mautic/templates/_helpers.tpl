{{- define "mautic.image" -}}
docker.io/beclab/mautic-mautic:7.2.4-apache
{{- end -}}

{{/* Generated once and reused on upgrade. */}}
{{- define "mautic.dbSecret" -}}
{{- $root := index . 0 -}}
{{- $key := index . 1 -}}
{{- $existing := lookup "v1" "Secret" $root.Release.Namespace "mautic-db" -}}
{{- if and $existing $existing.data (index $existing.data $key) -}}
{{- index $existing.data $key | b64dec -}}
{{- else -}}
{{- randAlphaNum 32 -}}
{{- end -}}
{{- end -}}

{{- define "mautic.env" -}}
- name: MAUTIC_DB_HOST
  value: mysql
- name: MAUTIC_DB_PORT
  value: "3306"
- name: MAUTIC_DB_DATABASE
  value: mautic
- name: MAUTIC_DB_USER
  value: mautic
- name: MAUTIC_DB_PASSWORD
  valueFrom:
    secretKeyRef:
      name: mautic-db
      key: MYSQL_PASSWORD
- name: MAUTIC_SITE_URL
  value: "https://{{ .Values.domain.mautic }}"
- name: MAUTIC_MESSENGER_DSN_EMAIL
  value: "doctrine://default"
- name: MAUTIC_MESSENGER_DSN_HIT
  value: "doctrine://default"
- name: POD_IP
  valueFrom:
    fieldRef:
      fieldPath: status.podIP
- name: MAUTIC_CONFIG_PARAMETERS
  value: '{"site_url":"https://{{ .Values.domain.mautic }}"}'
- name: PHP_INI_VALUE_DATE_TIMEZONE
  value: "{{ .Values.olaresEnv.TIMEZONE | default "UTC" }}"
{{- end -}}

{{- define "mautic.mounts" -}}
- name: var
  mountPath: /var/www/html/var
- name: data
  mountPath: /var/www/html/config
  subPath: config
- name: data
  mountPath: /var/www/html/var/logs
  subPath: logs
- name: data
  mountPath: /var/www/html/docroot/media/files
  subPath: media/files
- name: data
  mountPath: /var/www/html/docroot/media/images
  subPath: media/images
{{- end -}}
