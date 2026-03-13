data "hcloud_location" "selected" {
  name = var.location
}

resource "hcloud_network" "private" {
  name     = "${local.prefix}-net"
  ip_range = var.private_network_cidr
}

resource "hcloud_network_subnet" "private" {
  type         = "cloud"
  network_id   = hcloud_network.private.id
  network_zone = var.network_zone
  ip_range     = var.private_subnet_cidr
}

resource "hcloud_server" "control_plane" {
  name        = local.control_plane_name
  server_type = var.control_plane_type
  image       = var.image
  location    = var.location
  ssh_keys    = var.ssh_keys

  labels = {
    platform    = var.platform_name
    environment = var.environment
    role        = "control-plane"
  }
}

resource "hcloud_server_network" "control_plane" {
  server_id = hcloud_server.control_plane.id
  subnet_id = hcloud_network_subnet.private.id
}

resource "hcloud_server" "workers" {
  count       = var.worker_count
  name        = local.worker_names[count.index]
  server_type = var.worker_type
  image       = var.image
  location    = var.location
  ssh_keys    = var.ssh_keys

  labels = {
    platform    = var.platform_name
    environment = var.environment
    role        = "worker"
  }
}

resource "hcloud_server_network" "workers" {
  count     = var.worker_count
  server_id = hcloud_server.workers[count.index].id
  subnet_id = hcloud_network_subnet.private.id
}
