# No secret, no account id and no domain name is set here (§6/§10/§31 of the
# fast-track instructions) — each is a real operational value this repository
# does not fabricate. Populate once it exists; Terraform behaves correctly
# either way (see each variable's description in variables.tf).

log_retention_days        = 30
rds_backup_retention_days = 7
provider_mode             = "mock"
