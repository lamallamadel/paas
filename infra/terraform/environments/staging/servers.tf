resource "openstack_compute_keypair_v2" "operator" {
  name       = "paas-staging"
  public_key = var.ssh_public_key
}

resource "openstack_compute_instance_v2" "node" {
  for_each    = local.nodes
  name        = "paas-staging-${each.key}"
  flavor_name = each.value.flavor
  image_name  = var.image_name
  key_pair    = openstack_compute_keypair_v2.operator.name
  user_data = templatefile("${path.module}/firewall.sh.tftpl", {
    server       = each.value.role == "server"
    admin_cidrs  = var.admin_cidrs
    private_cidr = local.cidr
  })

  network {
    port           = openstack_networking_port_v2.public[each.key].id
    access_network = true
  }

  network {
    port = openstack_networking_port_v2.private[each.key].id
  }

  lifecycle {
    # Neither a newer image under the same name nor another administrator address
    # may replace a running server. A server replaced on purpose takes the new values.
    ignore_changes = [image_name, image_id, user_data]
  }
}

# Kubernetes data: it survives the replacement of the server.
resource "openstack_blockstorage_volume_v3" "data" {
  for_each             = local.nodes
  name                 = "paas-staging-${each.key}-data"
  size                 = var.data_volume_gb
  volume_type          = "high-speed"
  enable_online_resize = true

  lifecycle {
    prevent_destroy = true
  }
}

resource "openstack_compute_volume_attach_v2" "data" {
  for_each    = local.nodes
  instance_id = openstack_compute_instance_v2.node[each.key].id
  volume_id   = openstack_blockstorage_volume_v3.data[each.key].id
}

resource "ovh_cloud_project_alerting" "spending" {
  service_name      = var.service_name
  email             = var.alert_email
  monthly_threshold = var.monthly_alert_eur
  delay             = 86400
}
