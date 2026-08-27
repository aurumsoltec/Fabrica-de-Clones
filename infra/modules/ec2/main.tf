/**
 * EC2 compute host, container runtime substrate (P17.08).
 *
 * One instance, no orchestrator, no autoscaling group — `aws-topology.md`
 * §2.1 fixes this until gate G-A fires. The security group is the only
 * network boundary: no SSH port is ever opened (AC-2), and only CloudFront's
 * published origin-facing IP ranges may reach the application ports.
 */

locals {
  prefix = "vyra-${var.environment}"
  # architecture.md §2.1 processes served on the compute origin. `web` and
  # `api` both default their own PORT to 3000 (packages/config/src/schema.ts);
  # the compose file (docker/docker-compose.yml) and this security group
  # disambiguate them onto distinct host ports.
  web_port = 3000
  api_port = 3001
}

data "aws_vpc" "default" {
  default = true
}

# AWS-managed prefix list of CloudFront's origin-facing IP ranges — this is
# how "only CloudFront reaches the dynamic origin" (P17.03 AC-1, P17.08 AC-2)
# is enforced without a private-origin VPC feature this lean baseline does
# not need yet.
data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "app" {
  name        = "${local.prefix}-app"
  description = "${local.prefix} compute host: inbound only from CloudFront origin-facing ranges, no SSH"
  vpc_id      = data.aws_vpc.default.id
  tags        = merge(var.tags, { Name = "${local.prefix}-app" })
}

resource "aws_security_group_rule" "web_from_cloudfront" {
  type              = "ingress"
  security_group_id = aws_security_group.app.id
  from_port         = local.web_port
  to_port           = local.web_port
  protocol          = "tcp"
  prefix_list_ids   = [data.aws_ec2_managed_prefix_list.cloudfront.id]
  description       = "web origin - CloudFront only"
}

resource "aws_security_group_rule" "api_from_cloudfront" {
  type              = "ingress"
  security_group_id = aws_security_group.app.id
  from_port         = local.api_port
  to_port           = local.api_port
  protocol          = "tcp"
  prefix_list_ids   = [data.aws_ec2_managed_prefix_list.cloudfront.id]
  description       = "api origin - CloudFront only"
}

resource "aws_security_group_rule" "egress_all" {
  type              = "egress"
  security_group_id = aws_security_group.app.id
  from_port         = 0
  to_port           = 0
  protocol          = "-1"
  cidr_blocks       = ["0.0.0.0/0"]
}

# P17.08 AC-2 — admin access is SSM Session Manager only (granted via the IAM
# instance profile's AmazonSSMManagedInstanceCore attachment); no ingress
# rule for port 22 exists anywhere in this module.

data "aws_ssm_parameter" "al2023_ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "app" {
  ami                    = data.aws_ssm_parameter.al2023_ami.value
  instance_type          = var.instance_type
  iam_instance_profile   = var.instance_profile
  vpc_security_group_ids = [aws_security_group.app.id]

  # CloudFront (P17.03) reaches this instance over the public internet, on
  # the ports the security group above restricts to CloudFront's own
  # origin-facing ranges. A private VPC origin is the eventual, stricter
  # replacement for this — not required by the lean baseline (aws-topology.md
  # §8) and not built here to avoid the added complexity before it earns its
  # place.
  associate_public_ip_address = true

  # NFR-11 / AC-5 — no product data on the instance disk. The root volume
  # holds only the OS, the container runtime and pulled images; it is
  # replaceable without loss, which is exactly what the statelessness
  # assertion (P17.08 AC-5) verifies.
  root_block_device {
    volume_size = 20
    volume_type = "gp3"
    encrypted   = true
  }

  metadata_options {
    http_tokens = "required" # IMDSv2 only.
  }

  user_data = templatefile("${path.module}/templates/user_data.sh.tpl", {
    environment = var.environment
  })

  tags = merge(var.tags, { Name = "${local.prefix}-app" })

  lifecycle {
    # A new AMI/user_data does not need to destroy the running instance —
    # deployment (P17.11) replaces the running containers, not the host.
    ignore_changes = [ami, user_data]
  }
}
