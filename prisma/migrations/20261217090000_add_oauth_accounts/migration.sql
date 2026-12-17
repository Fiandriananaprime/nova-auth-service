CREATE TABLE oauth_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    provider_account_id TEXT NOT NULL,
    email TEXT,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_oauth_accounts_provider_account UNIQUE (provider, provider_account_id),
    CONSTRAINT chk_oauth_accounts_provider CHECK (provider IN ('google', 'facebook'))
);

CREATE INDEX idx_oauth_accounts_user ON oauth_accounts(user_id);
