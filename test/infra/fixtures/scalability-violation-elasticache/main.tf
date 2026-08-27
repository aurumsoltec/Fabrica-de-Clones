resource "aws_elasticache_cluster" "bad" {
  cluster_id      = "seeded-violation"
  engine          = "redis"
  node_type       = "cache.t3.micro"
  num_cache_nodes = 1
}
