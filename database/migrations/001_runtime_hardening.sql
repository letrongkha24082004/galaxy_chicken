USE GalaxyChicken;
GO

-- Migration idempotent cho các ràng buộc và index phục vụ luồng runtime.

IF COL_LENGTH('Users', 'TokenVersion') IS NULL
    ALTER TABLE Users ADD TokenVersion INT NOT NULL
        CONSTRAINT DF_Users_TokenVersion DEFAULT 0;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Wallets_NonNegative')
BEGIN
    ALTER TABLE Wallets WITH CHECK
    ADD CONSTRAINT CK_Wallets_NonNegative CHECK (
        Balance >= 0 AND PendingBalance >= 0 AND TotalEarned >= 0 AND TotalSpent >= 0
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_PayoutRequests_Amounts')
BEGIN
    ALTER TABLE PayoutRequests WITH CHECK
    ADD CONSTRAINT CK_PayoutRequests_Amounts CHECK (
        Amount > 0 AND Fee >= 0 AND NetAmount >= 0 AND NetAmount <= Amount
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_GiftTransactions_Amounts')
BEGIN
    ALTER TABLE GiftTransactions WITH CHECK
    ADD CONSTRAINT CK_GiftTransactions_Amounts CHECK (
        Quantity > 0 AND TotalAmount > 0 AND PlatformFee >= 0
        AND ReceiverAmount >= 0 AND ReceiverAmount <= TotalAmount
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Messages_Conversation_Created')
    CREATE INDEX IX_Messages_Conversation_Created
    ON Messages (ConversationId, CreatedAt DESC)
    INCLUDE (SenderId, MessageType, IsDeleted, IsRead);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConversationParticipants_User_Active')
    CREATE INDEX IX_ConversationParticipants_User_Active
    ON ConversationParticipants (UserId, LeftAt, ConversationId)
    INCLUDE (Role, IsMuted, IsBlocked);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Notifications_User_Unread')
    CREATE INDEX IX_Notifications_User_Unread
    ON Notifications (UserId, IsRead, CreatedAt DESC);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Transactions_User_Created')
    CREATE INDEX IX_Transactions_User_Created
    ON Transactions (UserId, CreatedAt DESC)
    INCLUDE (Type, Amount, Status, BalanceAfter);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Reports_Status_Created')
    CREATE INDEX IX_Reports_Status_Created
    ON Reports (Status, CreatedAt DESC)
    INCLUDE (ReportType, ReportedUserId, PostId, CommentId);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PayoutRequests_Status_Created')
    CREATE INDEX IX_PayoutRequests_Status_Created
    ON PayoutRequests (Status, CreatedAt DESC)
    INCLUDE (UserId, WalletId, Amount, NetAmount);
GO

PRINT N'✅ Migration 001_runtime_hardening hoàn tất.';
GO
