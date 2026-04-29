variable "environment" {
  description = "Environment name"
  type        = string
  default     = "dev"
}

variable "platform_name" {
  description = "Platform name prefix"
  type        = string
  default     = "paas"
}

variable "hcloud_token" {
  description = "Hetzner Cloud API token"
  type        = string
  sensitive   = true
}

variable "location" {
  description = "Hetzner location"
  type        = string
  default     = "fsn1"
}

variable "private_network_cidr" {
  description = "Private network CIDR"
  type        = string
  default     = "10.20.0.0/16"
}

variable "control_plane_type" {
  description = "Server type for control plane"
  type        = string
  default     = "cpx21"
}

variable "worker_type" {
  description = "Server type for workers"
  type        = string
  default     = "cpx21"
}

variable "worker_count" {
  description = "Number of workers"
  type        = number
  default     = 2
}

variable "network_zone" {
  description = "Hetzner network zone"
  type        = string
  default     = "eu-central"
}

variable "private_subnet_cidr" {
  description = "Private subnet CIDR"
  type        = string
  default     = "10.20.1.0/24"
}

variable "image" {
  description = "Server image"
  type        = string
  default     = "ubuntu-24.04"
}

variable "ssh_keys" {
  description = "Hetzner SSH key names to inject"
  type        = list(string)
  default     = []
}


variable "ssh_allowed_cidrs" {
  description = "CIDRs allowed to reach SSH — no default, must be explicitly provided via .tfvars"
  type        = list(string)
}

variable "http_allowed_cidrs" {
  description = "CIDRs allowed to reach HTTP ingress (intentionally open for public web traffic)"
  type        = list(string)
  default     = ["0.0.0.0/0", "::/0"]
}

variable "k8s_api_allowed_cidrs" {
  description = "CIDRs allowed to reach Kubernetes API on control-plane — no default, must be explicitly provided via .tfvars"
  type        = list(string)
}
