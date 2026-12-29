terraform {
  required_version = ">= 1.10"

  required_providers {
    ovh = {
      source  = "ovh/ovh"
      version = "~> 2.27"
    }
    openstack = {
      source  = "terraform-provider-openstack/openstack"
      version = "~> 3.6"
    }
  }

  # The state holds the storage keys: it goes in a private bucket, created by hand first.
  # Its name and keys are given at init time, see docs/operations/STAGING.md.
  backend "s3" {
    key                         = "staging.tfstate"
    use_lockfile                = true
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}

# Credentials come from the environment: OVH_* and OS_*.
provider "ovh" {}

provider "openstack" {
  region = var.region
}
