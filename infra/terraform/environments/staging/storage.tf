locals {
  # The names of the platform cannot be taken by a project, whose buckets start with the prefix.
  buckets = merge(
    {
      backups = { name = "platform-${local.prefix}-backups", region = var.backup_region }
      etcd    = { name = "platform-${local.prefix}-etcd", region = var.backup_region }
    },
    { for project in var.projects_with_files : "project-${project}" => { name = "${local.prefix}-${project}", region = var.files_region } },
  )

  read_write = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:ListBucket", "s3:GetBucketLocation",
  "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts", "s3:ListBucketMultipartUploads"]

  # One account per use, limited to its bucket.
  accounts = merge(
    {
      # Used by the cluster: it adds backups, and can neither read nor delete them.
      backup-writer = { bucket = "backups", actions = ["s3:PutObject", "s3:AbortMultipartUpload"] }
      # Used by the operator, on a workstation, to restore.
      backup-reader = { bucket = "backups", actions = ["s3:GetObject", "s3:ListBucket", "s3:GetBucketLocation"] }
      etcd          = { bucket = "etcd", actions = local.read_write }
    },
    { for project in var.projects_with_files : "project-${project}" => { bucket = "project-${project}", actions = local.read_write } },
  )
}

# OVHcloud gives every right to the owner of a bucket, whatever the policies say.
# This account therefore owns them all, and nobody uses it.
resource "ovh_cloud_project_user" "owner" {
  service_name = var.service_name
  description  = "paas-staging bucket owner"
  role_names   = ["objectstore_operator"]
}

resource "ovh_cloud_storage_object_bucket" "bucket" {
  for_each      = local.buckets
  service_name  = var.service_name
  region        = each.value.region
  name          = each.value.name
  owner_user_id = ovh_cloud_project_user.owner.id

  versioning = { status = "ENABLED" }
  encryption = { algorithm = "AES256" }

  # Nobody can delete a backup before 14 days, not even with the account of the platform.
  object_lock = each.key == "backups" ? { mode = "COMPLIANCE", retention_days = 14 } : null

  lifecycle {
    # Destroying a bucket deletes its files.
    prevent_destroy = true
  }
}

resource "ovh_cloud_storage_object_bucket_lifecycle" "retention" {
  for_each     = local.buckets
  service_name = var.service_name
  bucket_id    = ovh_cloud_storage_object_bucket.bucket[each.key].id

  rules = concat(
    each.key != "backups" ? [] : [
      for kind, days in { daily = 14, weekly = 56 } : {
        id                      = kind
        status                  = "ENABLED"
        filter                  = { prefix = "${kind}/" }
        expiration              = { days = days }
      }
    ],
    [{
      # Deleted or replaced files stay recoverable for a while.
      id                                = "old-versions"
      status                            = "ENABLED"
      noncurrent_version_expiration     = { noncurrent_days = each.key == "backups" ? 1 : 30 }
      abort_incomplete_multipart_upload = { days_after_initiation = 2 }
    }],
  )
}

resource "ovh_cloud_project_user" "account" {
  for_each     = local.accounts
  service_name = var.service_name
  description  = "paas-staging ${each.key}"
  role_names   = ["objectstore_operator"]
}

resource "ovh_cloud_project_user_s3_credential" "account" {
  for_each     = local.accounts
  service_name = var.service_name
  user_id      = ovh_cloud_project_user.account[each.key].id
}

resource "ovh_cloud_project_user_s3_policy" "account" {
  for_each     = local.accounts
  service_name = var.service_name
  user_id      = ovh_cloud_project_user.account[each.key].id
  policy = jsonencode({
    Statement = [{
      Sid    = "Limited"
      Effect = "Allow"
      Action = each.value.actions
      Resource = [
        "arn:aws:s3:::${local.buckets[each.value.bucket].name}",
        "arn:aws:s3:::${local.buckets[each.value.bucket].name}/*",
      ]
    }]
  })
}
