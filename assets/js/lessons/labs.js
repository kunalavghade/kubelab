// Live labs shown in lessons (after the lesson's first animation). Each lab gets its own
// simulated cluster: `setup` runs silently first, `suggest` are one-click commands.
export const LIVE_LABS = {
  architecture: {
    title: 'Follow a real command through the cluster',
    intro: 'Same journey as above, but on a running cluster. Create a Deployment and watch the API server store it, the controllers create pods, the scheduler place them and the kubelets start them.',
    suggest: [
      ['kubectl create deployment web --image=nginx --replicas=3', 'the full journey'],
      ['kubectl get pods -o wide', 'see where they landed'],
      ['kubectl scale deployment web --replicas=6', 'more pods, same path'],
      ['kubectl delete deployment web', 'everything goes away'],
    ],
  },
  'kubectl-basics': {
    suggest: [['kubectl get nodes -o wide', 'the machines'], ['kubectl get pods -A', 'everything running'], ['kubectl run hello --image=kubelab/hello:1.0', 'make a change'], ['kubectl describe pod hello', 'the details and events']],
  },
  pods: {
    title: 'Pods on a live cluster',
    suggest: [
      ['kubectl run hello --image=kubelab/hello:1.0', 'a healthy pod'],
      ['kubectl run crash --image=kubelab/crash', 'a pod that keeps crashing'],
      ['kubectl run oops --image=nginx:does-not-exist', 'an image that cannot be pulled'],
      ['kubectl get pods', 'compare their STATUS'],
      ['kubectl logs crash --previous', 'why it crashed'],
      ['kubectl delete pod hello', 'a bare pod never comes back'],
    ],
  },
  manifests: {
    suggest: [['cat deployment.yaml', 'read the manifest'], ['kubectl apply -f deployment.yaml', 'send it to the API server'], ["sed -i 's/replicas: 3/replicas: 5/' deployment.yaml", 'change the desired state'], ['kubectl diff -f deployment.yaml', 'preview the change'], ['kubectl apply -f deployment.yaml', 'the cluster converges']],
  },
  'labels-selectors': {
    setup: ['kubectl create deployment web --image=kubelab/hello:1.0 --replicas=3 --port=8080', 'kubectl expose deployment web --port=80 --target-port=8080'],
    suggest: [['kubectl get pods --show-labels', 'every pod is tagged app=web'], ['kubectl label pod $(kubectl get pods -l app=web -o name | head -1 | cut -d/ -f2) app=debug --overwrite', 'relabel one pod'], ['kubectl get pods --show-labels', 'the ReplicaSet made a replacement'], ['kubectl get endpoints web', 'the Service dropped the relabelled pod']],
  },
  namespaces: {
    suggest: [['kubectl create namespace shop', 'a new namespace'], ['kubectl create deployment web --image=nginx -n shop', 'a deployment inside it'], ['kubectl create deployment web --image=nginx', 'same name, other namespace'], ['kubectl get deploy -A', 'both exist']],
  },
  replicasets: {
    title: 'Watch self-healing happen',
    setup: ['kubectl create deployment web --image=nginx --replicas=3'],
    suggest: [
      ['kubectl delete pod -l app=web --wait=false', 'delete every pod'],
      ['kubectl get pods', 'replacements are already there'],
      ['kubectl scale deployment web --replicas=6', 'want 6'],
      ['sim node down node-2', 'a whole node dies'],
      ['sleep 30', 'give the controllers time'],
      ['sim node up node-2', 'bring it back'],
    ],
  },
  deployments: {
    title: 'A rolling update, live',
    setup: ['kubectl apply -f deployment.yaml'],
    suggest: [
      ['kubectl set image deployment/web nginx=nginx:1.26', 'start a rolling update'],
      ['kubectl rollout status deployment/web', 'watch old pods swap for new'],
      ['kubectl set image deployment/web nginx=nginx:broken', 'ship a bad image'],
      ['kubectl get pods', 'the old pods keep serving'],
      ['kubectl rollout undo deployment/web', 'roll back'],
      ['kubectl rollout history deployment/web', 'every revision'],
    ],
  },
  'pod-networking': {
    setup: ['kubectl create deployment hello --image=kubelab/hello:1.0 --replicas=3 --port=8080', 'kubectl run client --image=busybox:1.37 -- sleep 3600'],
    suggest: [['kubectl get pods -o wide', 'every pod has its own IP'], ["kubectl exec client -- wget -qO- http://$(kubectl get pods -l app=hello -o jsonpath='{.items[0].status.podIP}'):8080", 'call a pod by IP'], ['kubectl delete pod -l app=hello --wait=false', 'replace the pods'], ['kubectl get pods -o wide', 'new pods, new IPs']],
  },
  services: {
    title: 'A Service spreading traffic',
    setup: ['kubectl create deployment hello --image=kubelab/hello:1.0 --replicas=3 --port=8080', 'kubectl expose deployment hello --port=80 --target-port=8080', 'kubectl run client --image=busybox:1.37 -- sleep 3600'],
    suggest: [
      ['kubectl exec client -- wget -qO- http://hello', 'one request — which pod answers?'],
      ['kubectl exec client -- wget -qO- http://hello', 'again: another pod'],
      ['kubectl get endpoints hello', 'the pods behind the Service'],
      ['kubectl scale deployment hello --replicas=1', 'fewer endpoints'],
      ['kubectl expose deployment hello --name=hello-np --type=NodePort --port=80 --target-port=8080', 'open it on every node'],
    ],
  },
  dns: {
    setup: ['kubectl create deployment hello --image=kubelab/hello:1.0 --replicas=2 --port=8080', 'kubectl expose deployment hello --port=80 --target-port=8080', 'kubectl run client --image=busybox:1.37 -- sleep 3600'],
    suggest: [['kubectl exec client -- nslookup hello', 'short name'], ['kubectl exec client -- nslookup hello.default.svc.cluster.local', 'full name'], ['kubectl exec client -- cat /etc/resolv.conf', 'the search list'], ['kubectl exec client -- wget -qO- http://hello', 'name → IP → pod']],
  },
  ingress: {
    title: 'Requests through the Ingress',
    setup: ['kubectl apply -f deployment.yaml -f service.yaml -f ingress.yaml'],
    suggest: [
      ['curl http://shop.example.com/', '/ goes to web'],
      ['curl http://shop.example.com/api', 'no api Service yet: 503'],
      ['kubectl create deployment api --image=kubelab/hello:1.0 --port=8080', 'deploy the api'],
      ['kubectl expose deployment api --port=80 --target-port=8080', 'give it a Service'],
      ['curl http://shop.example.com/api', 'now /api works'],
    ],
  },
  configmaps: {
    setup: ['kubectl apply -f configmap.yaml', 'kubectl create deployment web --image=nginx', 'kubectl set env deployment/web --from=configmap/app-config'],
    suggest: [['kubectl exec deploy/web -- env', 'settings as env vars'], ['kubectl get configmap app-config -o yaml', 'the ConfigMap']],
  },
  secrets: {
    setup: ['kubectl apply -f secret.yaml'],
    suggest: [['kubectl get secret db-secret -o yaml', 'base64, not encrypted'], ["kubectl get secret db-secret -o jsonpath='{.data.POSTGRES_PASSWORD}' | base64 -d", 'anyone with read access sees it'], ['kubectl auth can-i get secrets --as=system:serviceaccount:default:default', 'who may read it']],
  },
  storage: {
    suggest: [['kubectl apply -f statefulset.yaml', 'claims are created and bound'], ['kubectl get pvc', 'one claim per pod'], ['kubectl exec db-0 -- sh -c "echo saved > /var/lib/postgresql/data/note"', 'write some data'], ['kubectl delete pod db-0', 'lose the pod'], ['kubectl exec db-0 -- cat /var/lib/postgresql/data/note', 'the data survived']],
  },
  resources: {
    title: 'When pods do not fit',
    suggest: [['kubectl create deployment big --image=nginx --replicas=8', 'eight pods'], ['kubectl set resources deployment big --requests=cpu=600m', 'each asks for 0.6 CPU'], ['kubectl get pods', 'some wait in the queue'], ['kubectl describe pod -l app=big | grep -A2 Events', 'Insufficient cpu'], ['kubectl top pods', 'requests vs real usage']],
  },
  jobs: {
    suggest: [['kubectl apply -f job.yaml', 'pods run to completion'], ['kubectl get jobs,pods', 'watch the completions'], ['sleep 30', 'let them finish'], ['kubectl logs job/pi', 'the result']],
  },
  daemonsets: {
    suggest: [['kubectl apply -f daemonset.yaml', 'one pod per node'], ['kubectl get pods -o wide -l app=log-agent', 'see where they run'], ['kubectl taint nodes node-3 dedicated=gpu:NoSchedule', 'taint a node'], ['kubectl delete pod -l app=log-agent --wait=false', 'they come back on every node']],
  },
  statefulsets: {
    title: 'Stable names and disks',
    suggest: [['kubectl apply -f statefulset.yaml', 'db-0, then db-1, then db-2'], ['kubectl get pods -l app=db', 'one at a time, in order'], ['sleep 40', 'let all three start'], ['kubectl delete pod db-1', 'same name comes back'], ['kubectl scale statefulset db --replicas=1', 'highest ordinals go first'], ['kubectl get pvc', 'the disks stay']],
  },
  'first-app': {
    title: 'Deploy the whole shop',
    suggest: [['kubectl apply -f shop/', 'everything at once'], ['kubectl get all -n shop', 'what got created'], ['curl http://shop.example.com/', 'the front end'], ['curl http://shop.example.com/api', 'the API'], ['kubectl scale deployment web -n shop --replicas=0', 'break it'], ['curl http://shop.example.com/', '503'], ['kubectl scale deployment web -n shop --replicas=2', 'fix it']],
  },
  scheduling: {
    title: 'Steer the scheduler',
    suggest: [['kubectl taint nodes node-1 gpu=true:NoSchedule', 'keep pods off node-1'], ['kubectl create deployment web --image=nginx --replicas=6', 'six pods'], ['kubectl get pods -o wide', 'none on node-1'], ['kubectl set resources deployment web --requests=cpu=700m', 'make them big'], ['kubectl get events --field-selector reason=FailedScheduling | tail -2', 'why some wait']],
  },
  autoscaling: {
    title: 'The HPA reacting to load',
    setup: ['kubectl apply -f deployment.yaml -f service.yaml -f hpa.yaml'],
    suggest: [['sim load web', 'start a load generator'], ['kubectl get hpa', 'CPU climbs'], ['sleep 30', 'time passes'], ['kubectl get hpa', 'more replicas'], ['kubectl delete pod -l run=load-generator', 'stop the load'], ['sleep 60', 'scale-down after the window']],
  },
  'network-policies': {
    title: 'Block and allow traffic',
    setup: ['kubectl apply -f deployment.yaml -f service.yaml', 'kubectl run client --image=busybox:1.37 -- sleep 3600'],
    suggest: [
      ['kubectl exec client -- wget -qO- -T 2 http://web', 'open by default'],
      ['kubectl apply -f networkpolicy.yaml', 'default deny + one allow rule'],
      ['kubectl exec client -- wget -qO- -T 2 http://web', 'now blocked'],
      ['kubectl label pod client role=frontend', 'become a frontend'],
      ['kubectl exec client -- wget -qO- -T 2 http://web', 'allowed again'],
    ],
  },
  maintenance: {
    title: 'Drain a node safely',
    setup: ['kubectl apply -f deployment.yaml -f pdb.yaml'],
    suggest: [['kubectl drain node-1 --ignore-daemonsets', 'evict everything (the PDB keeps 2 up)'], ['kubectl get pods -o wide', 'pods moved away'], ['kubectl uncordon node-1', 'back in service']],
  },
  debugging: {
    title: 'Three broken pods to fix',
    setup: ['kubectl create deployment api --image=kubelab/hello:1.0', 'kubectl set image deployment/api hello=kubelab/hello:9.9', 'kubectl run crash --image=kubelab/crash', 'kubectl run db --image=postgres:17'],
    suggest: [['kubectl get pods', 'what is wrong?'], ['kubectl describe pod -l app=api | tail -5', 'image pull errors'], ['kubectl logs crash --previous', 'why it crashed'], ['kubectl logs db', 'missing password'], ['kubectl rollout undo deployment/api', 'fix the image']],
  },
  'helm-kustomize': {
    suggest: [['helm install site charts/web', 'install a chart'], ['helm upgrade site charts/web -f charts/web/values-prod.yaml', 'upgrade with prod values'], ['helm history site', 'revisions'], ['helm rollback site 1', 'roll back'], ['kubectl apply -k kustomize/overlays/dev', 'a Kustomize overlay']],
  },
};

// Live manifest editors (shown right after the lesson's live lab, or its first animation).
export const MANIFEST_LABS = {
  manifests: { file: 'deployment.yaml', title: 'Change the manifest, watch the cluster follow' },
  deployments: { file: 'deployment.yaml', title: 'Edit the Deployment: scale it, roll out a new image', intro: 'Set <code>replicas: 5</code> and Apply to scale. Change <code>image: nginx:1.27</code> to <code>nginx:1.26</code> and Apply to watch a rolling update (press <b>⏱ +10s</b> to let time pass). Click a line to light up the pods it controls.' },
  services: { file: 'service.yaml', setup: ['kubectl apply -f deployment.yaml'], title: 'Edit the Service', intro: 'Apply it, then change <code>type: ClusterIP</code> to <code>NodePort</code> or the selector to <code>app: nope</code> and Apply again — watch the links to the pods appear and disappear. Click <code>selector</code> to see which pods it matches.' },
};
