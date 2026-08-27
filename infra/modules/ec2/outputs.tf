output "instance_id" {
  value = aws_instance.app.id
}

output "private_dns" {
  value = aws_instance.app.private_dns
}

output "public_dns" {
  value = aws_instance.app.public_dns
}

output "app_security_group_id" {
  value = aws_security_group.app.id
}

output "web_port" {
  value = local.web_port
}

output "api_port" {
  value = local.api_port
}
