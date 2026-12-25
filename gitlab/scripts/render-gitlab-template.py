#!/usr/bin/env python3
"""Post-process helm template output for gitlab-in-olares Helm chart templates."""
import re
import sys


def strip_horizontal_pod_autoscalers(text: str) -> str:
    """Drop HorizontalPodAutoscaler documents (Helm chart default; legacy v16 had none)."""
    parts = re.split(r"^---\s*\n", text, flags=re.M)
    kept = [p for p in parts if p.strip() and not re.search(
        r"^kind:\s*[\"']?HorizontalPodAutoscaler[\"']?", p, re.M
    )]
    if not kept:
        return text
    out = kept[0]
    for doc in kept[1:]:
        out += "---\n" + doc
    return out


def strip_helm_tests(text: str) -> str:
    """Drop helm test resources (webservice test-runner Pod and its ConfigMap); they never run on install."""
    return re.sub(r"(?m)^# Source: [^\n]*/templates/tests/[^\n]*\n[\s\S]*?^---\n", "", text)


def ensure_replicas_without_hpa(text: str) -> str:
    """After removing HPA, set static replica counts (match former minReplicas)."""
    text = text.replace(
        """    app.kubernetes.io/version: v18.10.1
  annotations:
    
spec:
  selector:
    matchLabels:
      app: gitlab-shell
      release: gitlab
      
  template:""",
        """    app.kubernetes.io/version: v18.10.1
  annotations:
    
spec:
  replicas: 1
  selector:
    matchLabels:
      app: gitlab-shell
      release: gitlab
      
  template:""",
        1,
    )
    text = text.replace(
        """    app.kubernetes.io/version: v18.10.1
  annotations:
    
spec:
  selector:
    matchLabels:
      app: kas
      release: gitlab
      
  template:""",
        """    app.kubernetes.io/version: v18.10.1
  annotations:
    
spec:
  replicas: 1
  selector:
    matchLabels:
      app: kas
      release: gitlab
      
  template:""",
        1,
    )
    text = text.replace(
        """    queue-pod-name: all-in-1
  annotations:
    
spec:
  selector:
    matchLabels:
      app: sidekiq
      release: gitlab
      
      queue-pod-name: all-in-1
  template:""",
        """    queue-pod-name: all-in-1
  annotations:
    
spec:
  replicas: 1
  selector:
    matchLabels:
      app: sidekiq
      release: gitlab
      
      queue-pod-name: all-in-1
  template:""",
        1,
    )
    text = text.replace(
        """spec:
  # Don't provide replicas when HPA are present
  # replicas: 2
  selector:
    matchLabels:
      app: webservice
      release: gitlab
      
      
      gitlab.com/webservice-name: default
  template:""",
        """spec:
  replicas: 1
  selector:
    matchLabels:
      app: webservice
      release: gitlab
      
      
      gitlab.com/webservice-name: default
  template:""",
        1,
    )
    text = text.replace(
        """spec:
  # Don't provide replicas when HPA are present
  # replicas: 2
  selector:
    matchLabels:
      app: registry
      release: gitlab
  template:""",
        """spec:
  replicas: 1
  selector:
    matchLabels:
      app: registry
      release: gitlab
  template:""",
        1,
    )
    return text


def strip_documents(text: str, source_suffix: str) -> str:
    """Drop rendered documents whose "# Source:" path ends with source_suffix."""
    pattern = r"(?m)^# Source: [^\n]*" + re.escape(source_suffix) + r"\n[\s\S]*?^---\n"
    return re.sub(pattern, "", text)


def main() -> None:
    path_in = sys.argv[1]
    path_out = sys.argv[2]
    with open(path_in, encoding="utf-8") as f:
        text = f.read()

    # Namespace and in-cluster DNS
    text = re.sub(r"(?m)^(\s*)namespace: gitlab$", r"\1namespace: {{ .Release.Namespace }}", text)
    text = text.replace('namespace: "gitlab"', "namespace: {{ .Release.Namespace }}")
    text = text.replace(".gitlab.svc", ".{{ .Release.Namespace }}.svc")
    # Full cluster DNS FQDN: bare *.svc can cause ndots/DNS lookup timeouts; skip if already .svc.cluster.local
    text = re.sub(
        r"(\{\{ \.Release\.Namespace \}\})\.svc(?!\.cluster\.local)",
        r"\1.svc.cluster.local",
        text,
    )
    # ConfigMap cross-ref: namespace/name (not chart paths like gitlab/charts/...)
    text = re.sub(
        r"(?<![\w/])gitlab/gitlab-",
        "{{ .Release.Namespace }}/gitlab-",
        text,
    )
    # shared-secrets generate-secrets script: kubectl must target install NS (not helm template default "gitlab")
    text = text.replace("namespace=gitlab\n", "namespace={{ .Release.Namespace }}\n")
    # selfsign job: kubectl label uses $namespace; helm output may omit assignment (rely on empty = fragile)
    _selfsign_prefix = (
        "          certname=gitlab-wildcard-tls\n"
        "          # create wildcard certificate secret\n"
        "          kubectl create secret tls $certname"
    )
    _selfsign_prefix_fixed = (
        "          namespace={{ .Release.Namespace }}\n"
        "          certname=gitlab-wildcard-tls\n"
        "          # create wildcard certificate secret\n"
        "          kubectl create secret tls $certname"
    )
    if _selfsign_prefix in text and "namespace={{ .Release.Namespace }}\n          certname=gitlab-wildcard-tls" not in text:
        text = text.replace(_selfsign_prefix, _selfsign_prefix_fixed, 1)

    # app-service finds the main workload by the app name (OAC E-401); the webservice Service keeps its name.
    text, count = re.subn(
        r"(# Source: gitlab/charts/gitlab/charts/webservice/templates/deployment\.yaml\n"
        r"apiVersion: apps/v1\n"
        r"kind: Deployment\n"
        r"metadata:\n"
        r"  name: )gitlab-webservice-default\n",
        r"\1{{ .Release.Name }}\n",
        text,
        count=1,
    )
    if count != 1:
        sys.exit("Expected exactly one webservice Deployment")

    # Without an ingress controller nothing reads the gitlab-shell TCP services ConfigMap.
    text = strip_documents(text, "/nginx-tcp-configmap.yml")

    # Helm 9.x emits HPAs by default; strip to align with legacy single-file manifest
    text = strip_horizontal_pod_autoscalers(text)
    text = strip_helm_tests(text)
    text = ensure_replicas_without_hpa(text)

    # Kubernetes 1.25+ / Olares: deprecated API versions removed from apiserver
    text = upgrade_k8s_api_versions(text)

    with open(path_out, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"Wrote {path_out}")


def upgrade_k8s_api_versions(text: str) -> str:
    """Align rendered manifests with modern clusters (no policy/v1beta1, autoscaling/v2beta1)."""
    text = text.replace("apiVersion: policy/v1beta1", "apiVersion: policy/v1")
    text = text.replace("apiVersion: autoscaling/v2beta1", "apiVersion: autoscaling/v2")
    return text


if __name__ == "__main__":
    main()
