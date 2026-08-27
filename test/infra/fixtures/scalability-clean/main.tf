resource "aws_db_instance" "ok" {
  identifier = "clean"
  engine     = "postgres"
  multi_az   = false
}

resource "aws_sqs_queue" "ok" {
  name = "clean-queue"
}
