SET XACT_ABORT ON;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE object_id = OBJECT_ID('PayoutRequests')
    AND name = 'UX_PayoutRequests_TransactionRef'
)
BEGIN
  CREATE UNIQUE INDEX UX_PayoutRequests_TransactionRef
    ON PayoutRequests (TransactionRef)
    WHERE TransactionRef IS NOT NULL;
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE object_id = OBJECT_ID('AdEventDedup')
    AND name = 'IX_AdEventDedup_CreatedAt'
)
BEGIN
  CREATE INDEX IX_AdEventDedup_CreatedAt ON AdEventDedup (CreatedAt);
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE object_id = OBJECT_ID('VideoViewDedup')
    AND name = 'IX_VideoViewDedup_CreatedAt'
)
BEGIN
  CREATE INDEX IX_VideoViewDedup_CreatedAt ON VideoViewDedup (CreatedAt);
END;
GO
