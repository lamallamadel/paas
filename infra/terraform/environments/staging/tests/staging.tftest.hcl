# Offline: the providers are simulated, nothing is created.
mock_provider "ovh" {
  mock_resource "ovh_cloud_project_user" {
    defaults = { id = "1234" }
  }
}
mock_provider "openstack" {}

variables {
  service_name        = "test"
  admin_cidrs         = ["203.0.113.7/32"]
  ssh_public_key      = "ssh-ed25519 test"
  alert_email         = "alerts@example.com"
  monthly_alert_eur   = 150
  projects_with_files = ["acme"]
}

run "staging" {
  command = plan

  assert {
    condition     = toset([for r in openstack_networking_secgroup_rule_v2.web : r.port_range_min]) == toset([80, 443])
    error_message = "Only 80 and 443 are public."
  }
  assert {
    condition     = alltrue([for r in openstack_networking_secgroup_rule_v2.admin : r.remote_ip_prefix == "203.0.113.7/32"]) && length(openstack_networking_secgroup_rule_v2.admin) == 2
    error_message = "SSH and the Kubernetes API are for the administrators only."
  }
  assert {
    condition     = one(openstack_networking_port_v2.private["server-1"].fixed_ip).ip_address == yamldecode(file("../../../environments/staging.yaml")).kubeApiAddress
    error_message = "The network policies allow another API address."
  }
  assert {
    condition     = jsondecode(ovh_cloud_project_user_s3_policy.account["backup-writer"].policy).Statement[0].Action == ["s3:PutObject", "s3:AbortMultipartUpload"]
    error_message = "The cluster must not read nor delete backups."
  }
  assert {
    condition     = ovh_cloud_storage_object_bucket.bucket["backups"].object_lock.retention_days == 14 && ovh_cloud_storage_object_bucket.bucket["backups"].region == "SBG"
    error_message = "Backups are locked, in another region."
  }
  assert {
    condition     = ovh_cloud_storage_object_bucket.bucket["project-acme"].name == "paas-vercite-ai-acme" && upper(yamldecode(file("../../../environments/staging.yaml")).s3Region) == ovh_cloud_storage_object_bucket.bucket["project-acme"].region
    error_message = "The platform tells apps another bucket."
  }
}

run "secrets_have_the_names_of_the_catalog" {
  command = apply # simulated too

  assert {
    condition = length(setsubtract(keys(output.infisical), flatten([
      for s in yamldecode(file("../../../secrets/catalog.staging.yaml")).secrets : values(s.mappings)
    ]))) == 0
    error_message = "The cluster would not read these secrets."
  }
}

run "servers_are_not_open_to_everyone" {
  command = plan
  variables {
    admin_cidrs = ["0.0.0.0/0"]
  }
  expect_failures = [var.admin_cidrs]
}

run "backups_leave_the_region" {
  command = plan
  variables {
    backup_region = "GRA"
  }
  expect_failures = [var.backup_region]
}
