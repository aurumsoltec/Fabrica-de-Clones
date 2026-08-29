resource "aws_eks_cluster" "bad" {
  name     = "seeded-violation"
  role_arn = "arn:aws:iam::123456789012:role/example"
}
