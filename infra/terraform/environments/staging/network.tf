locals {
  settings = yamldecode(file("${path.module}/../../../environments/staging.yaml"))
  prefix   = replace(local.settings.domain, ".", "-")
  cidr     = "10.30.0.0/24"

  # The network policies allow the API at this exact address.
  nodes = {
    server-1 = { role = "server", address = local.settings.kubeApiAddress, flavor = var.server_flavor }
    worker-1 = { role = "agent", address = "10.30.0.11", flavor = var.worker_flavor }
    worker-2 = { role = "agent", address = "10.30.0.12", flavor = var.worker_flavor }
  }
}

data "openstack_networking_network_v2" "public" {
  name = "Ext-Net"
}

resource "openstack_networking_network_v2" "private" {
  name = "paas-staging"
}

resource "openstack_networking_subnet_v2" "private" {
  name       = "paas-staging"
  network_id = openstack_networking_network_v2.private.id
  cidr       = local.cidr
  no_gateway = true

  allocation_pool {
    start = "10.30.0.100"
    end   = "10.30.0.200"
  }
}

# Nothing enters unless a rule below allows it. Every server can reach the Internet.
# firewall.sh.tftpl repeats these rules inside the servers.
resource "openstack_networking_secgroup_v2" "public" {
  for_each    = toset(var.security_groups ? ["server", "agent"] : [])
  name        = "paas-staging-public-${each.key}"
  description = "Public side of the ${each.key} nodes"
}

resource "openstack_networking_secgroup_rule_v2" "web" {
  for_each          = toset(var.security_groups ? ["80", "443"] : [])
  security_group_id = openstack_networking_secgroup_v2.public["server"].id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = tonumber(each.key)
  port_range_max    = tonumber(each.key)
  remote_ip_prefix  = "0.0.0.0/0"
}

resource "openstack_networking_secgroup_rule_v2" "admin" {
  for_each          = { for pair in setproduct(["22", "6443"], var.admin_cidrs) : join(" ", pair) => pair if var.security_groups }
  security_group_id = openstack_networking_secgroup_v2.public["server"].id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = tonumber(each.value[0])
  port_range_max    = tonumber(each.value[0])
  remote_ip_prefix  = each.value[1]
}

resource "openstack_networking_secgroup_v2" "private" {
  count       = var.security_groups ? 1 : 0
  name        = "paas-staging-private"
  description = "Between the nodes"
}

resource "openstack_networking_secgroup_rule_v2" "between_nodes" {
  count             = var.security_groups ? 1 : 0
  security_group_id = openstack_networking_secgroup_v2.private[0].id
  direction         = "ingress"
  ethertype         = "IPv4"
  remote_group_id   = openstack_networking_secgroup_v2.private[0].id
}

# Addresses belong to the ports, not to the servers: replacing a server keeps them.
resource "openstack_networking_port_v2" "public" {
  for_each           = local.nodes
  name               = "paas-staging-${each.key}-public"
  network_id         = data.openstack_networking_network_v2.public.id
  security_group_ids = var.security_groups ? [openstack_networking_secgroup_v2.public[each.value.role].id] : null

  lifecycle {
    prevent_destroy = true
  }
}

resource "openstack_networking_port_v2" "private" {
  for_each           = local.nodes
  name               = "paas-staging-${each.key}-private"
  network_id         = openstack_networking_network_v2.private.id
  security_group_ids = var.security_groups ? [openstack_networking_secgroup_v2.private[0].id] : null

  fixed_ip {
    subnet_id  = openstack_networking_subnet_v2.private.id
    ip_address = each.value.address
  }
}
