# No secret, no account id and no domain name is set here (§6/§10/§31 of the
# fast-track instructions) — each is a real operational value this repository
# does not fabricate. Populate once it exists; Terraform behaves correctly
# either way (see each variable's description in variables.tf).
#
# provider_mode = "live" is the one place this repository intentionally
# departs from the mock-by-default rule — aws-topology.md §7 requires exactly
# that: production, and only production, runs live.

log_retention_days        = 90
rds_backup_retention_days = 30
provider_mode             = "live"
