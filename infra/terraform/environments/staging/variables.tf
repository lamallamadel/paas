variable "service_name" {
  description = "Identifier of the Public Cloud project."
  type        = string
}

variable "region" {
  description = "Region of the servers."
  type        = string
  default     = "GRA11"
}

variable "files_region" {
  description = "Region of the project files, close to the servers. Same as s3Region in infra/environments/staging.yaml."
  type        = string
  default     = "GRA"
}

variable "backup_region" {
  description = "Region of the backups. It must not be the one of the servers."
  type        = string
  default     = "SBG"

  validation {
    condition     = !startswith(var.region, var.backup_region)
    error_message = "Backups must survive the loss of the region of the servers."
  }
}

variable "admin_cidrs" {
  description = "Addresses allowed to reach SSH and the Kubernetes API."
  type        = set(string)

  validation {
    condition     = length(var.admin_cidrs) > 0 && alltrue([for c in var.admin_cidrs : can(cidrhost(c, 0)) && tonumber(split("/", c)[1]) >= 24])
    error_message = "Give precise IPv4 ranges, /24 at most, such as 203.0.113.7/32."
  }
}

variable "security_groups" {
  description = "Also filter in the network of OVHcloud. Turn off when the project has a quota of 0 groups."
  type        = bool
  default     = true
}

variable "ssh_public_key" {
  description = "Public key of the operator."
  type        = string
}

variable "alert_email" {
  description = "Receives the spending alerts."
  type        = string
}

variable "monthly_alert_eur" {
  description = "Monthly spending that triggers an alert. It does not stop anything."
  type        = number
}

variable "server_flavor" {
  type    = string
  default = "b3-8"
}

variable "worker_flavor" {
  type    = string
  default = "b3-8"
}

variable "image_name" {
  type    = string
  default = "Ubuntu 24.04"
}

variable "data_volume_gb" {
  description = "Disk of each server that holds the Kubernetes data. It can grow, never shrink."
  type        = number
  default     = 50
}

variable "projects_with_files" {
  description = "Projects that use the s3 service: each gets its bucket and its keys."
  type        = set(string)
  default     = []
}
