locals {
  prefix = "${var.platform_name}-${var.environment}"

  control_plane_name = "${local.prefix}-cp-1"

  worker_names = [
    for i in range(var.worker_count) :
    format("%s-wk-%d", local.prefix, i + 1)
  ]
}
