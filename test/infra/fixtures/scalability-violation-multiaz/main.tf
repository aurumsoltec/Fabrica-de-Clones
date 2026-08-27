resource "aws_db_instance" "bad" {
  identifier = "seeded-violation"
  engine     = "postgres"
  multi_az   = true
}
