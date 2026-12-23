# Copyright 2026 Lotus AI Works LLC. Proprietary and confidential.
#
# OpenTofu integration snippet for SOW 00/11/01/01 (Real-time Authentication).
# Merge these variables, Lambda environment settings, and API Gateway wiring
# into the existing OpenTofu configuration from SOW 00/11/01.
#
# Rules from SOW (p. 9):
# - The Gateway's address does not change.
# - Everything sits in the same AWS account and Region as the Gateway.
# - One way out: the checking Lambda may reach Cognito and Meeting Forest and nothing else.

variable "cognito_issuer" {
  type        = string
  description = "Existing Amazon Cognito User Pool issuer URL (https://cognito-idp.<region>.amazonaws.com/<pool_id>)"
}

variable "cognito_client_id" {
  type        = string
  description = "Existing Amazon Cognito App Client ID"
}

variable "meeting_forest_endpoint" {
  type        = string
  description = "Existing Safi Meeting Forest Chat real-time verification endpoint URL"
}

variable "auth_check_timeout_ms" {
  type        = number
  default     = 3000
  description = "Strict timeout (ms) for Cognito/Meeting Forest checks before failing closed (503)"
}

# Attach these environment variables to the Gateway checking Lambda (Node 22):
#
# resource "aws_lambda_function" "gateway_realtime_auth" {
#   function_name = "${var.gateway_name}-realtime-auth"
#   runtime       = "nodejs22.x"
#   handler       = "dist/src/gateway/lambda-handler.handler"
#   filename      = var.gateway_auth_zip_path
#   role          = aws_iam_role.gateway_realtime_auth.arn
#   timeout       = 10
#
#   environment {
#     variables = {
#       COGNITO_ISSUER          = var.cognito_issuer
#       COGNITO_CLIENT_ID       = var.cognito_client_id
#       MEETING_FOREST_ENDPOINT = var.meeting_forest_endpoint
#       AUTH_CHECK_TIMEOUT_MS   = tostring(var.auth_check_timeout_ms)
#       VERIFIED_IDENTITY_HEADER = "x-verified-identity"
#     }
#   }
# }

# If the Lambda runs inside a VPC, enforce "One way out" on its security group:
# - Allow outbound HTTPS (443) ONLY to the Cognito & Meeting Forest endpoints/IPs.
# - Deny all other outbound traffic.
# - For Test A05 (Fail closed), temporarily block egress to MEETING_FOREST_ENDPOINT
#   and confirm every Gateway call returns 503 and no downstream API executes.
