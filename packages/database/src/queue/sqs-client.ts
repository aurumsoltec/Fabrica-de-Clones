import { SQSClient } from '@aws-sdk/client-sqs';

/**
 * SQS client construction (P7.03).
 *
 * `VYRA_QUEUE_ENDPOINT` overrides the endpoint for LocalStack (tests) or a
 * developer's own instance, mirroring `VYRA_TEST_DATABASE_URL`'s resolution
 * order in `ephemeral-postgres.ts`. Absent, the SDK's default AWS resolution
 * applies (real SQS, credentials from the environment/role).
 */
export interface CreateSqsClientOptions {
  endpoint?: string;
  region?: string;
}

export function createSqsClient(options: CreateSqsClientOptions = {}): SQSClient {
  const endpoint = options.endpoint ?? process.env.VYRA_QUEUE_ENDPOINT;
  const region = options.region ?? process.env.AWS_REGION ?? 'us-east-1';

  return new SQSClient({
    region,
    ...(endpoint
      ? {
          endpoint,
          // LocalStack does not validate these; a real deployment supplies
          // real credentials through the environment/role, never here.
          credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
        }
      : {}),
  });
}
