# The images of the platform, built together by dev-cluster.yml.
# Each reads the cache that its own workflow fills on master.
group "default" {
  targets = ["dashboard", "control-plane", "backup"]
}

target "dashboard" {
  context    = "dashboard"
  tags       = ["ghcr.io/lamallamadel/paas-dashboard:dev"]
  cache-from = ["type=gha,scope=paas-dashboard"]
}

target "control-plane" {
  context    = "control-plane"
  tags       = ["ghcr.io/lamallamadel/paas-control-plane:dev"]
  cache-from = ["type=gha,scope=paas-control-plane"]
}

target "backup" {
  context    = "infra/images/backup"
  tags       = ["ghcr.io/lamallamadel/paas-backup:dev"]
  cache-from = ["type=gha,scope=paas-backup"]
}
