-- Create the schema if it does not already exist.
CREATE SCHEMA IF NOT EXISTS silentparcel;

-- Create the audit_logs table.
CREATE TABLE IF NOT EXISTS silentparcel.audit_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    action VARCHAR(50) NOT NULL,
    resource_type VARCHAR(50) NOT NULL,
    resource_id VARCHAR(100) NOT NULL,
    user_id VARCHAR(100),
    ip_address INET,
    user_agent TEXT,
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create indexes for common audit queries.
CREATE INDEX IF NOT EXISTS idx_audit_logs_action
    ON silentparcel.audit_logs(action);

CREATE INDEX IF NOT EXISTS idx_audit_logs_resource
    ON silentparcel.audit_logs(resource_type, resource_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user
    ON silentparcel.audit_logs(user_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
    ON silentparcel.audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_ip
    ON silentparcel.audit_logs(ip_address);

-- Document the table and its columns.
COMMENT ON TABLE silentparcel.audit_logs
    IS 'Stores audit trail for system activities';

COMMENT ON COLUMN silentparcel.audit_logs.action
    IS 'Type of action performed (file_upload, file_download, room_create, etc.)';

COMMENT ON COLUMN silentparcel.audit_logs.resource_type
    IS 'Type of resource (file, chat_room, user, etc.)';

COMMENT ON COLUMN silentparcel.audit_logs.resource_id
    IS 'ID of the resource being acted upon';

COMMENT ON COLUMN silentparcel.audit_logs.user_id
    IS 'ID of the user performing the action (nullable for anonymous actions)';

COMMENT ON COLUMN silentparcel.audit_logs.ip_address
    IS 'IP address of the client';

COMMENT ON COLUMN silentparcel.audit_logs.user_agent
    IS 'User agent string from the client';

COMMENT ON COLUMN silentparcel.audit_logs.metadata
    IS 'Additional metadata about the action in JSON format';

-- Enable row-level security.
ALTER TABLE silentparcel.audit_logs ENABLE ROW LEVEL SECURITY;

-- Create a view summarizing audit activity.
CREATE OR REPLACE VIEW silentparcel.audit_summary AS
SELECT
    action,
    resource_type,
    COUNT(*) AS count,
    MIN(created_at) AS first_occurrence,
    MAX(created_at) AS last_occurrence
FROM silentparcel.audit_logs
GROUP BY action, resource_type
ORDER BY count DESC;

-- Return recent audit records for a resource.
CREATE OR REPLACE FUNCTION silentparcel.get_resource_audit_logs(
    p_resource_type VARCHAR(50),
    p_resource_id VARCHAR(100),
    p_limit INTEGER DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    action VARCHAR(50),
    user_id VARCHAR(100),
    ip_address INET,
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE SQL
AS $$
    SELECT
        al.id,
        al.action,
        al.user_id,
        al.ip_address,
        al.metadata,
        al.created_at
    FROM silentparcel.audit_logs AS al
    WHERE al.resource_type = p_resource_type
      AND al.resource_id = p_resource_id
    ORDER BY al.created_at DESC
    LIMIT p_limit;
$$;
