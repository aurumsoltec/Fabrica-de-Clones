resource "aws_lb" "bad" {
  name               = "seeded-violation"
  load_balancer_type = "application"
}
