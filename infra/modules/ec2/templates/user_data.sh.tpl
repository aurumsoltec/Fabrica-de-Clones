#!/bin/bash
# infra/modules/ec2 — baseline bootstrap only (P17.08 AC-1).
#
# This installs the container runtime and points it at ECR; it does NOT
# deploy an application image. Deployment is a distinct, SSM-driven action
# (scripts/deploy/cutover.sh, run by the CI `deploy` stage — P17.11), kept
# out of the AMI/user-data path so a new image never requires re-launching
# the instance.
set -euo pipefail

dnf install -y docker
systemctl enable --now docker

# Docker Compose v2 plugin (Amazon Linux 2023 does not package it by default).
mkdir -p /usr/local/lib/docker/cli-plugins
curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

mkdir -p /opt/vyra

# CloudWatch agent — ships container stdout/stderr to this environment's log
# groups (P17.12). Configuration is supplied at deploy time by
# scripts/deploy/cutover.sh, not baked in here, so a log-group rename never
# requires a new AMI.
dnf install -y amazon-cloudwatch-agent

echo "ENVIRONMENT=${environment}" > /opt/vyra/environment.env
