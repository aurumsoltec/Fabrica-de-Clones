/**
 * RDS PostgreSQL with pgvector, Single-AZ, PITR (P17.05).
 *
 * `vyra_migrator` / `vyra_app` are NOT created here — they are created by
 * `packages/database/migrations/0001_roles_and_extensions.sql`, run by the
 * existing migration tooling (P2.02) once this instance exists. The
 * privilege assertions AC-3 requires (`vyra_app` lacks BYPASSRLS, is not a
 * table owner, cannot run DDL) are already covered by
 * `packages/database/test/migrations.integration.test.ts` — this module's
 * job is the server those roles run on, not the roles themselves.
 *
 * Multi-AZ is deliberately never set to `true` here — that is gate G-D
 * (`scalability-gates.md`), enforced by
 * `scripts/infra/check-scalability-gate.mjs`.
 */

locals {
  prefix = "vyra-${var.environment}"

  # ADR-0007 — pgvector needs PostgreSQL 15.2+/14.7+/13.10+; pinned to a
  # single tested minor version rather than "latest 16.x" so an RDS-initiated
  # minor upgrade is never a silent surprise.
  engine_version = "16.4"
}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

resource "aws_db_subnet_group" "this" {
  name       = "${local.prefix}-db"
  subnet_ids = data.aws_subnets.default.ids
  tags       = merge(var.tags, { Name = "${local.prefix}-db" })
}

resource "aws_security_group" "db" {
  name        = "${local.prefix}-db"
  description = "${local.prefix} RDS: inbound Postgres from the compute host only"
  vpc_id      = data.aws_vpc.default.id
  tags        = merge(var.tags, { Name = "${local.prefix}-db" })
}

resource "aws_security_group_rule" "db_ingress_from_app" {
  type                     = "ingress"
  security_group_id        = aws_security_group.db.id
  from_port                = 5432
  to_port                  = 5432
  protocol                 = "tcp"
  source_security_group_id = var.app_security_group_id
  description              = "Postgres from the compute host security group of this environment only"
}

resource "aws_security_group_rule" "db_egress_all" {
  type              = "egress"
  security_group_id = aws_security_group.db.id
  from_port         = 0
  to_port           = 0
  protocol          = "-1"
  cidr_blocks       = ["0.0.0.0/0"]
}

resource "aws_db_parameter_group" "this" {
  name   = "${local.prefix}-postgres16"
  family = "postgres16"

  # rds.force_ssl=1 — P17.05 AC-5: a non-TLS connection is rejected, not
  # merely discouraged.
  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot"
  }

  tags = var.tags
}

resource "aws_db_instance" "this" {
  identifier     = "${local.prefix}-db"
  engine         = "postgres"
  engine_version = local.engine_version
  instance_class = var.instance_class

  allocated_storage     = var.allocated_storage_gb
  max_allocated_storage = var.allocated_storage_gb * 5
  storage_type          = "gp3"
  storage_encrypted     = true
  kms_key_id            = var.kms_key_arn

  db_name                       = "vyra"
  username                      = "vyra_root"
  manage_master_user_password   = true
  master_user_secret_kms_key_id = var.kms_key_arn

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false

  parameter_group_name = aws_db_parameter_group.this.name

  # Single-AZ at MVP (aws-topology.md §4). Do not set this to true without
  # gate G-D firing (scalability-gates.md) and an ADR amendment.
  multi_az = false

  # PITR: any retention > 0 gives continuous backup within the window
  # (P17.05 AC-4). OQ-P17-02's documented default is 7 days; production may
  # override via `rds_backup_retention_days`.
  backup_retention_period = var.backup_retention_days
  backup_window           = "05:00-06:00" # America/Sao_Paulo off-peak, expressed in UTC.
  maintenance_window      = "sun:06:30-sun:07:30"
  copy_tags_to_snapshot   = true

  deletion_protection       = var.environment == "production"
  skip_final_snapshot       = var.environment != "production"
  final_snapshot_identifier = var.environment == "production" ? "${local.prefix}-final-${formatdate("YYYYMMDD-hhmm", timestamp())}" : null

  apply_immediately = var.environment != "production"

  tags = merge(var.tags, { Name = "${local.prefix}-db" })

  lifecycle {
    ignore_changes = [final_snapshot_identifier]
  }
}
