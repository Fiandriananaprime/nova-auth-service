import type { Address, AdminRole, UserRole } from "@Fiandriananaprime/nova_api_type";
import {
  ExternalServiceError,
  UpstreamServiceError,
} from "../errorHandler/AppError.js";

export type UserClientResponse = {
        id: string;
        firstName: string;
        lastName: string;
        email: string | null;
        phone: string | null;
        role: string;
};

export type UserProfileUpdate = {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
};

export class UserClient {
  constructor(private readonly baseUrl: string) {}

  private internalHeaders(): Record<string, string> {
    const token = process.env["INTERNAL_SERVICE_TOKEN"];
    if (!token) throw new ExternalServiceError("user", "calling an internal endpoint");
    return {
      "Content-Type": "application/json",
      "x-internal-service-token": token,
    };
  }

  private async throwResponseError(
    response: Response,
    operation: string,
  ): Promise<never> {
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }

    if (
      response.status < 500 &&
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null
    ) {
      const error = body.error as {
        code?: unknown;
        message?: unknown;
        details?: unknown;
      };
      throw new UpstreamServiceError(
        response.status,
        typeof error.code === "string" ? error.code : "UPSTREAM_REQUEST_ERROR",
        typeof error.message === "string"
          ? error.message
          : `User service rejected the request while ${operation}`,
        error.details,
      );
    }

    throw new ExternalServiceError("user", operation);
  }

  async createUser(data: {
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    role?: UserRole;
    adminRole?: AdminRole;
  }): Promise<UserClientResponse> {
    const response = await fetch(`${this.baseUrl}/internal/users`, {
      method: "POST",
      headers: this.internalHeaders(),
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      await this.throwResponseError(response, "creating the user");
    }

    return (await response.json()) as UserClientResponse;
  }

  async getUserAddresses(userId: string): Promise<{address:Address[]}> {
    const response = await fetch(
      `${this.baseUrl}/internal/users/${encodeURIComponent(userId)}/addresses`,
      { headers: this.internalHeaders(), signal: AbortSignal.timeout(5000) },
    );
    if(!response.ok) {
      await this.throwResponseError(response, "fetching addresses");
    }
    return (await response.json()) as { address: Address[] };
  }

  async updateProfile(userId: string, data: UserProfileUpdate): Promise<unknown> {
    const response = await fetch(
      `${this.baseUrl}/internal/users/${encodeURIComponent(userId)}/profile`,
      {
        method: "PATCH",
        headers: this.internalHeaders(),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) await this.throwResponseError(response, "updating the user profile");
    return response.json();
  }

  async activateSellerRole(userId: string): Promise<void> {
    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/users/${encodeURIComponent(userId)}/role`,
        {
          method: "PATCH",
          headers: this.internalHeaders(),
          body: JSON.stringify({ role: "seller" }),
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      throw new ExternalServiceError("user", "activating the seller role");
    }

    if (!response.ok) await this.throwResponseError(response, "activating the seller role");
  }
  
  async deleteUser(id: string): Promise<void> {
    const response = await fetch(
        `${this.baseUrl}/internal/users/${id}`,
        {
        method: "DELETE",
        headers: this.internalHeaders(),
        signal: AbortSignal.timeout(5000),
        },
    );

    if (!response.ok) {
        await this.throwResponseError(response, "rolling back user creation");
    }
    }
}
