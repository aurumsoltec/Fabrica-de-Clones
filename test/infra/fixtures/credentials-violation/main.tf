# Seeded violation for scripts/infra/check-no-long-lived-credentials.mjs.
# No credential-shaped value appears here — only the forbidden secret NAMES
# cicd.md §6 forbids a workflow or provider block from referencing at all,
# which is what the check actually flags (long-lived keys belong to OIDC
# federation, never a stored static credential).
provider "aws" {
  region = "sa-east-1"
  # A real provider block would never set these directly; referencing the
  # names themselves is already the violation this fixture exists to prove.
  access_key = "AWS_ACCESS_KEY_ID"    # ff19:allow — the value is the forbidden name itself, not a real key
  secret_key = "AWS_SECRET_ACCESS_KEY" # ff19:allow — the value is the forbidden name itself, not a real secret
}
