import * as z from "zod";

/** our own messages, so they're safe to log */
export class ServiceError extends Error {
  constructor(
    message: string,
    /** only a new login fixes "login". everything else can be tried again */
    readonly reason: "login" | "other" = "other",
    /** how long we were asked to wait, in milliseconds */
    readonly wait = 0,
  ) {
    super(message);
  }
}

/** sends a request to a service, and gives up after 5 seconds */
export async function send(
  service: string,
  url: string,
  options: RequestInit = {},
) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(5000),
  }).catch(() => {
    throw new ServiceError(`couldn't reach ${service}`);
  });
  if (response.status === 429) {
    const seconds = Number(response.headers.get("retry-after")) || 60;
    throw new ServiceError(
      `${service} asked us to slow down`,
      "other",
      seconds * 1000,
    );
  }
  return response;
}

/** checks that an answer is what we expect before anything uses it */
export async function read<Schema extends z.ZodType>(
  service: string,
  response: Response,
  schema: Schema,
): Promise<z.infer<Schema>> {
  if (response.status === 401) {
    throw new ServiceError(`${service} didn't accept the login`, "login");
  }
  if (!response.ok) {
    throw new ServiceError(`${service} answered ${response.status}`);
  }
  return check(service, await response.json().catch(() => null), schema);
}

export function check<Schema extends z.ZodType>(
  service: string,
  answer: unknown,
  schema: Schema,
): z.infer<Schema> {
  const checked = schema.safeParse(answer);
  if (!checked.success) {
    throw new ServiceError(
      `${service}'s answer wasn't in the shape we expected`,
    );
  }
  return checked.data;
}

/** other errors could include a token or a private address */
export function explain(error: unknown) {
  if (error instanceof ServiceError) return error.message;
  return error instanceof Error ? error.name : "unknown error";
}
