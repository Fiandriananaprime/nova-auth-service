import { AppError } from "../errorHandler/AppError.js";

export interface LoginAttemptService {
  assertAllowed(identifier: string): Promise<void>;
  recordFailure(identifier: string): Promise<void>;
  clear(identifier: string): Promise<void>;
}

export const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;
export const DEFAULT_LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function loginRateLimitError(): AppError {
  return new AppError(
    "LOGIN_RATE_LIMITED",
    429,
    "Too many login attempts. Try again later.",
  );
}

type AttemptWindow = { failures: number; resetAt: number };

export class InMemoryLoginAttemptService implements LoginAttemptService {
  private readonly attempts = new Map<string, AttemptWindow>();

  constructor(
    private readonly maxAttempts = DEFAULT_MAX_LOGIN_ATTEMPTS,
    private readonly windowMs = DEFAULT_LOGIN_WINDOW_MS,
  ) {}

  async assertAllowed(identifier: string): Promise<void> {
    const current = this.attempts.get(identifier);
    if (!current) return;
    if (current.resetAt <= Date.now()) {
      this.attempts.delete(identifier);
      return;
    }
    if (current.failures >= this.maxAttempts) throw loginRateLimitError();
  }

  async recordFailure(identifier: string): Promise<void> {
    const now = Date.now();
    const current = this.attempts.get(identifier);
    if (!current || current.resetAt <= now) {
      this.attempts.set(identifier, { failures: 1, resetAt: now + this.windowMs });
      return;
    }
    current.failures += 1;
  }

  async clear(identifier: string): Promise<void> {
    this.attempts.delete(identifier);
  }
}
