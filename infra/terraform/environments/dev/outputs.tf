output "environment" {
  value = var.environment
}

output "platform_prefix" {
  value = local.prefix
}

output "network_name" {
  value = hcloud_network.private.name
}

output "network_id" {
  value = hcloud_network.private.id
}

output "subnet_id" {
  value = hcloud_network_subnet.private.id
}

output "control_plane_name" {
  value = hcloud_server.control_plane.name
}

output "control_plane_ipv4" {
  value = hcloud_server.control_plane.ipv4_address
}

output "worker_names" {
  value = [for s in hcloud_server.workers : s.name]
}

output "worker_ipv4s" {
  value = [for s in hcloud_server.workers : s.ipv4_address]
}

output "location" {
  value = data.hcloud_location.selected.name
}


output "firewall_name" {
  value = hcloud_firewall.platform.name
}
