output "entry_address" {
  description = "Target of the DNS record *.paas.vercite.ai."
  value       = openstack_compute_instance_v2.node["server-1"].access_ip_v4
}

output "cluster" {
  description = "Input of infra/scripts/bootstrap/install-k3s.sh. Holds no secret."
  value = {
    environment = "staging"
    entry       = openstack_compute_instance_v2.node["server-1"].access_ip_v4
    ssh_user    = "ubuntu"
    nodes = [for name, node in local.nodes : {
      name    = name
      role    = node.role
      address = node.address
      volume  = openstack_blockstorage_volume_v3.data[name].id
    }]
  }
}

locals {
  endpoints = { for key, bucket in local.buckets : key => "s3.${lower(bucket.region)}.io.cloud.ovh.net" }
  keys      = ovh_cloud_project_user_s3_credential.account
}

output "infisical" {
  description = "Values to enter in Infisical, under the names of infra/secrets/catalog.staging.yaml."
  sensitive   = true
  value = {
    PLATFORM_BACKUP_S3_ENDPOINT          = "https://${local.endpoints.backups}"
    PLATFORM_BACKUP_S3_REGION            = lower(local.buckets.backups.region)
    PLATFORM_BACKUP_S3_BUCKET            = local.buckets.backups.name
    PLATFORM_BACKUP_S3_ACCESS_KEY_ID     = local.keys["backup-writer"].access_key_id
    PLATFORM_BACKUP_S3_SECRET_ACCESS_KEY = local.keys["backup-writer"].secret_access_key
    # K3s wants a host name, without https://.
    PLATFORM_ETCD_S3_ENDPOINT   = local.endpoints.etcd
    PLATFORM_ETCD_S3_REGION     = lower(local.buckets.etcd.region)
    PLATFORM_ETCD_S3_BUCKET     = local.buckets.etcd.name
    PLATFORM_ETCD_S3_ACCESS_KEY = local.keys["etcd"].access_key_id
    PLATFORM_ETCD_S3_SECRET_KEY = local.keys["etcd"].secret_access_key
    # Prepared buckets and their keys. The platform notices new ones by itself.
    PLATFORM_FILES_POOL = jsonencode({ for key in local.pool : local.buckets[key].name => {
      access_key_id     = local.keys[key].access_key_id
      secret_access_key = local.keys[key].secret_access_key
    } })
  }
}

output "backup_reader" {
  description = "For the operator only, to restore. Never in the cluster nor in Infisical."
  sensitive   = true
  value = {
    access_key_id     = local.keys["backup-reader"].access_key_id
    secret_access_key = local.keys["backup-reader"].secret_access_key
  }
}

output "project_files" {
  description = "Content of the secret <project>-s3-credentials of each project."
  sensitive   = true
  value = { for project in var.projects_with_files : project => {
    bucket            = local.buckets["project-${project}"].name
    access_key_id     = local.keys["project-${project}"].access_key_id
    secret_access_key = local.keys["project-${project}"].secret_access_key
  } }
}
