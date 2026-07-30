-- =====================================================
-- GALAXY CHICKEN SOCIAL NETWORK - COMPLETE DATABASE SCHEMA
-- SQL Server 2014+ Compatible
-- Version: 3.0 (Unified Production Ready)
-- Created: January 2026
-- =====================================================

-- Tạo Database
IF NOT EXISTS (SELECT * FROM sys.databases WHERE name = 'GalaxyChicken')
BEGIN
    CREATE DATABASE GalaxyChicken;
END
GO

USE GalaxyChicken;
GO

-- =====================================================
-- 1. USERS & AUTHENTICATION
-- =====================================================

-- Bảng Users (Người dùng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Users')
CREATE TABLE Users (
    UserId INT IDENTITY(1,1) PRIMARY KEY,
    Email NVARCHAR(255) NOT NULL UNIQUE,
    PasswordHash NVARCHAR(255) NOT NULL,
    FullName NVARCHAR(100) NOT NULL,
    Username NVARCHAR(50) NOT NULL UNIQUE,
    Avatar NVARCHAR(500) DEFAULT 'default-avatar.png',
    CoverImage NVARCHAR(500) DEFAULT 'default-cover.png',
    Bio NVARCHAR(500),
    Location NVARCHAR(100),
    Website NVARCHAR(255),
    DateOfBirth DATE,
    Gender NVARCHAR(10),
    Phone NVARCHAR(20),
    Workplace NVARCHAR(255),
    Education NVARCHAR(255),
    IsActive BIT DEFAULT 1,
    SuspendedUntil DATETIME,
    IsVerified BIT DEFAULT 0,
    IsOnline BIT DEFAULT 0,
    IsPrivate BIT DEFAULT 0,
    TokenVersion INT NOT NULL DEFAULT 0,
    MustResetPassword BIT NOT NULL DEFAULT 0,
    LastSeen DATETIME,
    LastActivityAt DATETIME DEFAULT GETDATE(),
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE()
);

-- Bảng RefreshTokens (Quản lý phiên đăng nhập)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'RefreshTokens')
CREATE TABLE RefreshTokens (
    TokenId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    Token NVARCHAR(500) NOT NULL,
    DeviceInfo NVARCHAR(255),
    IpAddress NVARCHAR(50),
    ExpiresAt DATETIME NOT NULL,
    IsRevoked BIT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);

-- Bảng PasswordResets (Đặt lại mật khẩu)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PasswordResets')
CREATE TABLE PasswordResets (
    ResetId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    ResetToken NVARCHAR(255) NOT NULL,
    ExpiresAt DATETIME NOT NULL,
    IsUsed BIT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);

-- Bảng EmailVerifications (Xác thực email)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'EmailVerifications')
CREATE TABLE EmailVerifications (
    VerificationId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    VerificationToken NVARCHAR(255) NOT NULL,
    ExpiresAt DATETIME NOT NULL,
    IsVerified BIT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);

-- Bảng phiên OTP bền vững (chỉ lưu HMAC, không lưu OTP dạng rõ)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'OtpChallenges')
CREATE TABLE OtpChallenges (
    ChallengeKey NVARCHAR(320) NOT NULL PRIMARY KEY,
    OtpHash CHAR(64),
    Payload NVARCHAR(MAX),
    Attempts INT NOT NULL DEFAULT 0,
    ExpiresAt DATETIME2(0) NOT NULL,
    CreatedAt DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_OtpChallenges_Attempts CHECK (Attempts >= 0)
);

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID('OtpChallenges')
      AND name = 'IX_OtpChallenges_ExpiresAt'
)
CREATE INDEX IX_OtpChallenges_ExpiresAt ON OtpChallenges (ExpiresAt);

-- Bảng UserSettings (Cài đặt người dùng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'UserSettings')
CREATE TABLE UserSettings (
    SettingId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL UNIQUE,
    Language NVARCHAR(10) DEFAULT 'vi',
    Theme NVARCHAR(20) DEFAULT 'dark',
    NotifyLikes BIT DEFAULT 1,
    NotifyComments BIT DEFAULT 1,
    NotifyFriendRequests BIT DEFAULT 1,
    NotifyMessages BIT DEFAULT 1,
    NotifyMentions BIT DEFAULT 1,
    EmailNotifications BIT DEFAULT 1,
    ShowOnlineStatus BIT DEFAULT 1,
    AllowMessagesFrom NVARCHAR(20) DEFAULT 'everyone',
    TwoFactorEnabled BIT DEFAULT 0,
    TwoFactorSecret NVARCHAR(255),
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);

-- Bảng LoginHistory (Lịch sử đăng nhập)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'LoginHistory')
CREATE TABLE LoginHistory (
    HistoryId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    IpAddress NVARCHAR(50),
    DeviceInfo NVARCHAR(255),
    Location NVARCHAR(100),
    LoginStatus NVARCHAR(20) DEFAULT 'success',
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);
GO

-- =====================================================
-- 2. POSTS & CONTENT
-- =====================================================

-- Bảng Posts (Bài đăng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Posts')
CREATE TABLE Posts (
    PostId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    Content NVARCHAR(MAX),
    Privacy NVARCHAR(20) DEFAULT 'public',
    Location NVARCHAR(255),
    Feeling NVARCHAR(50),
    TaggedUsers NVARCHAR(MAX),
    OriginalPostId INT NULL,
    ShareCount INT DEFAULT 0,
    ViewCount INT DEFAULT 0,
    IsEdited BIT DEFAULT 0,
    IsPinned BIT DEFAULT 0,
    IsDeleted BIT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (OriginalPostId) REFERENCES Posts(PostId)
);

-- Bảng PostMedia (Ảnh/Video/File trong bài đăng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PostMedia')
CREATE TABLE PostMedia (
    MediaId INT IDENTITY(1,1) PRIMARY KEY,
    PostId INT NOT NULL,
    MediaType NVARCHAR(20) NOT NULL,
    MediaUrl NVARCHAR(500) NOT NULL,
    ThumbnailUrl NVARCHAR(500),
    FileName NVARCHAR(255),
    FileSize BIGINT,
    Width INT,
    Height INT,
    Duration INT,
    SortOrder INT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId) ON DELETE CASCADE
);

-- Bảng Hashtags
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Hashtags')
CREATE TABLE Hashtags (
    HashtagId INT IDENTITY(1,1) PRIMARY KEY,
    Name NVARCHAR(100) NOT NULL UNIQUE,
    UsageCount INT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE()
);

-- Bảng PostHashtags (Liên kết bài viết với hashtag)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PostHashtags')
CREATE TABLE PostHashtags (
    PostHashtagId INT IDENTITY(1,1) PRIMARY KEY,
    PostId INT NOT NULL,
    HashtagId INT NOT NULL,
    FOREIGN KEY (PostId) REFERENCES Posts(PostId) ON DELETE CASCADE,
    FOREIGN KEY (HashtagId) REFERENCES Hashtags(HashtagId),
    UNIQUE (PostId, HashtagId)
);

-- Bảng SavedPosts (Bài viết đã lưu)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SavedPosts')
CREATE TABLE SavedPosts (
    SavedId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    PostId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE,
    FOREIGN KEY (PostId) REFERENCES Posts(PostId),
    UNIQUE (UserId, PostId)
);

-- Bảng HiddenPosts (Bài viết đã ẩn)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'HiddenPosts')
CREATE TABLE HiddenPosts (
    HiddenId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    PostId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE,
    FOREIGN KEY (PostId) REFERENCES Posts(PostId),
    UNIQUE (UserId, PostId)
);
GO

-- =====================================================
-- 3. REACTIONS & INTERACTIONS
-- =====================================================

-- Bảng Reactions (Cảm xúc)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Reactions')
CREATE TABLE Reactions (
    ReactionId INT IDENTITY(1,1) PRIMARY KEY,
    PostId INT NULL,
    CommentId INT NULL,
    UserId INT NOT NULL,
    ReactionType NVARCHAR(20) NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng Likes (tương thích với code cũ)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Likes')
CREATE TABLE Likes (
    LikeId INT IDENTITY(1,1) PRIMARY KEY,
    PostId INT NULL,
    CommentId INT NULL,
    UserId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng Comments (Bình luận)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Comments')
CREATE TABLE Comments (
    CommentId INT IDENTITY(1,1) PRIMARY KEY,
    PostId INT NOT NULL,
    UserId INT NOT NULL,
    ParentCommentId INT NULL,
    Content NVARCHAR(2000) NOT NULL,
    MediaUrl NVARCHAR(500),
    MediaType NVARCHAR(20),
    ReactionCount INT DEFAULT 0,
    ReplyCount INT DEFAULT 0,
    IsEdited BIT DEFAULT 0,
    IsDeleted BIT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (ParentCommentId) REFERENCES Comments(CommentId)
);

-- Bảng Mentions (Nhắc đến người dùng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Mentions')
CREATE TABLE Mentions (
    MentionId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    MentionedUserId INT NOT NULL,
    PostId INT NULL,
    CommentId INT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (MentionedUserId) REFERENCES Users(UserId),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId) ON DELETE CASCADE
);
GO

-- =====================================================
-- 4. FRIENDSHIPS & RELATIONSHIPS
-- =====================================================

-- Bảng Friendships (Quan hệ bạn bè)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Friendships')
CREATE TABLE Friendships (
    FriendshipId INT IDENTITY(1,1) PRIMARY KEY,
    RequesterId INT NOT NULL,
    AddresseeId INT NOT NULL,
    Status NVARCHAR(20) DEFAULT 'pending',
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (RequesterId) REFERENCES Users(UserId),
    FOREIGN KEY (AddresseeId) REFERENCES Users(UserId),
    UNIQUE (RequesterId, AddresseeId)
);

-- Bảng Followers (Theo dõi)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Followers')
CREATE TABLE Followers (
    FollowId INT IDENTITY(1,1) PRIMARY KEY,
    FollowerId INT NOT NULL,
    FollowingId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (FollowerId) REFERENCES Users(UserId),
    FOREIGN KEY (FollowingId) REFERENCES Users(UserId),
    UNIQUE (FollowerId, FollowingId)
);

-- Bảng BlockedUsers (Chặn người dùng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'BlockedUsers')
CREATE TABLE BlockedUsers (
    BlockId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    BlockedUserId INT NOT NULL,
    Reason NVARCHAR(255),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (BlockedUserId) REFERENCES Users(UserId),
    UNIQUE (UserId, BlockedUserId)
);

-- Bảng CloseFriends (Bạn thân)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'CloseFriends')
CREATE TABLE CloseFriends (
    CloseFriendId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    FriendId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (FriendId) REFERENCES Users(UserId),
    UNIQUE (UserId, FriendId)
);
GO

-- =====================================================
-- 5. MESSAGING SYSTEM
-- =====================================================

-- Bảng Conversations (Cuộc trò chuyện)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Conversations')
CREATE TABLE Conversations (
    ConversationId INT IDENTITY(1,1) PRIMARY KEY,
    ConversationType NVARCHAR(20) DEFAULT 'private',
    GroupName NVARCHAR(100),
    GroupAvatar NVARCHAR(500),
    CreatedBy INT,
    LastMessageId INT,
    LastMessageAt DATETIME,
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (CreatedBy) REFERENCES Users(UserId)
);

-- Bảng ConversationParticipants (Thành viên cuộc trò chuyện)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ConversationParticipants')
CREATE TABLE ConversationParticipants (
    ParticipantId INT IDENTITY(1,1) PRIMARY KEY,
    ConversationId INT NOT NULL,
    UserId INT NOT NULL,
    Nickname NVARCHAR(100),
    Role NVARCHAR(20) DEFAULT 'member',
    IsMuted BIT DEFAULT 0,
    MutedUntil DATETIME,
    IsBlocked BIT DEFAULT 0,
    LastReadMessageId INT,
    JoinedAt DATETIME DEFAULT GETDATE(),
    LeftAt DATETIME NULL,
    FOREIGN KEY (ConversationId) REFERENCES Conversations(ConversationId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    UNIQUE (ConversationId, UserId)
);

-- Bảng Messages (Tin nhắn)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Messages')
CREATE TABLE Messages (
    MessageId INT IDENTITY(1,1) PRIMARY KEY,
    ConversationId INT NOT NULL,
    SenderId INT NOT NULL,
    ReplyToMessageId INT NULL,
    ForwardedFromMessageId INT NULL,
    Content NVARCHAR(MAX),
    MessageType NVARCHAR(20) DEFAULT 'text',
    IsEdited BIT DEFAULT 0,
    IsDeleted BIT DEFAULT 0,
    IsRead BIT DEFAULT 0,
    DeletedAt DATETIME,
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (ConversationId) REFERENCES Conversations(ConversationId) ON DELETE CASCADE,
    FOREIGN KEY (SenderId) REFERENCES Users(UserId),
    FOREIGN KEY (ReplyToMessageId) REFERENCES Messages(MessageId)
);

-- Bảng MessageMedia (File đính kèm tin nhắn)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MessageMedia')
CREATE TABLE MessageMedia (
    MediaId INT IDENTITY(1,1) PRIMARY KEY,
    MessageId INT NOT NULL,
    MediaType NVARCHAR(20) NOT NULL,
    MediaUrl NVARCHAR(500) NOT NULL,
    ThumbnailUrl NVARCHAR(500),
    FileName NVARCHAR(255),
    FileSize BIGINT,
    Width INT,
    Height INT,
    Duration INT,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (MessageId) REFERENCES Messages(MessageId) ON DELETE CASCADE
);

-- Bảng MessageReadStatus (Trạng thái đã đọc)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MessageReadStatus')
CREATE TABLE MessageReadStatus (
    ReadId INT IDENTITY(1,1) PRIMARY KEY,
    MessageId INT NOT NULL,
    UserId INT NOT NULL,
    ReadAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (MessageId) REFERENCES Messages(MessageId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    UNIQUE (MessageId, UserId)
);

-- Bảng MessageReactions (Cảm xúc tin nhắn)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MessageReactions')
CREATE TABLE MessageReactions (
    ReactionId INT IDENTITY(1,1) PRIMARY KEY,
    MessageId INT NOT NULL,
    UserId INT NOT NULL,
    ReactionType NVARCHAR(20) NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (MessageId) REFERENCES Messages(MessageId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    UNIQUE (MessageId, UserId)
);

-- Bảng MessageDeletedFor (xóa tin nhắn chỉ cho mình)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MessageDeletedFor')
CREATE TABLE MessageDeletedFor (
    Id INT IDENTITY(1,1) PRIMARY KEY,
    MessageId INT NOT NULL,
    UserId INT NOT NULL,
    DeletedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (MessageId) REFERENCES Messages(MessageId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    UNIQUE (MessageId, UserId)
);
GO

-- =====================================================
-- 6. CALLS & VIDEO
-- =====================================================

-- Bảng Calls (Cuộc gọi)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Calls')
CREATE TABLE Calls (
    CallId INT IDENTITY(1,1) PRIMARY KEY,
    ConversationId INT NOT NULL,
    CallerId INT NOT NULL,
    CallType NVARCHAR(20) NOT NULL,
    Status NVARCHAR(20) DEFAULT 'ringing',
    StartedAt DATETIME,
    EndedAt DATETIME,
    Duration INT,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (ConversationId) REFERENCES Conversations(ConversationId),
    FOREIGN KEY (CallerId) REFERENCES Users(UserId)
);

-- Bảng CallParticipants (Người tham gia cuộc gọi)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'CallParticipants')
CREATE TABLE CallParticipants (
    ParticipantId INT IDENTITY(1,1) PRIMARY KEY,
    CallId INT NOT NULL,
    UserId INT NOT NULL,
    Status NVARCHAR(20) DEFAULT 'invited',
    JoinedAt DATETIME,
    LeftAt DATETIME,
    FOREIGN KEY (CallId) REFERENCES Calls(CallId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- 7. NOTIFICATIONS
-- =====================================================

-- Bảng Notifications (Thông báo)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Notifications')
CREATE TABLE Notifications (
    NotificationId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    ActorId INT,
    Type NVARCHAR(50) NOT NULL,
    EntityType NVARCHAR(50),
    EntityId INT,
    Content NVARCHAR(500),
    Data NVARCHAR(MAX),
    IsRead BIT DEFAULT 0,
    ReadAt DATETIME,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE,
    FOREIGN KEY (ActorId) REFERENCES Users(UserId)
);

-- Bảng PushSubscriptions (Đăng ký push notification)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PushSubscriptions')
CREATE TABLE PushSubscriptions (
    SubscriptionId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    Endpoint NVARCHAR(500) NOT NULL,
    P256dhKey NVARCHAR(255),
    AuthKey NVARCHAR(255),
    DeviceType NVARCHAR(50),
    IsActive BIT DEFAULT 1,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);
GO

-- =====================================================
-- 8. STORIES
-- =====================================================

-- Bảng Stories
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Stories')
CREATE TABLE Stories (
    StoryId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    MediaUrl NVARCHAR(500) NOT NULL,
    MediaType NVARCHAR(20) NOT NULL,
    ThumbnailUrl NVARCHAR(500),
    Caption NVARCHAR(500),
    CaptionX FLOAT DEFAULT 50,
    CaptionY FLOAT DEFAULT 80,
    CaptionRotation FLOAT DEFAULT 0,
    BackgroundColor NVARCHAR(20),
    Privacy NVARCHAR(20) DEFAULT 'friends',
    ViewCount INT DEFAULT 0,
    ExpiresAt DATETIME NOT NULL,
    IsDeleted BIT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng StoryViews (Lượt xem story)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'StoryViews')
CREATE TABLE StoryViews (
    ViewId INT IDENTITY(1,1) PRIMARY KEY,
    StoryId INT NOT NULL,
    UserId INT NOT NULL,
    ViewedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (StoryId) REFERENCES Stories(StoryId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    UNIQUE (StoryId, UserId)
);

-- Bảng StoryReactions (Cảm xúc story)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'StoryReactions')
CREATE TABLE StoryReactions (
    ReactionId INT IDENTITY(1,1) PRIMARY KEY,
    StoryId INT NOT NULL,
    UserId INT NOT NULL,
    ReactionType NVARCHAR(20) NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (StoryId) REFERENCES Stories(StoryId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- 9. REPORTS & MODERATION
-- =====================================================

-- Bảng Reports (Báo cáo vi phạm)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Reports')
CREATE TABLE Reports (
    ReportId INT IDENTITY(1,1) PRIMARY KEY,
    ReporterId INT NOT NULL,
    ReportedUserId INT,
    PostId INT,
    CommentId INT,
    MessageId INT,
    StoryId INT,
    ReportType NVARCHAR(50) NOT NULL,
    Reason NVARCHAR(500),
    Status NVARCHAR(20) DEFAULT 'pending',
    ReviewedBy INT,
    ReviewedAt DATETIME,
    Resolution NVARCHAR(500),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (ReporterId) REFERENCES Users(UserId),
    FOREIGN KEY (ReportedUserId) REFERENCES Users(UserId),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId),
    FOREIGN KEY (ReviewedBy) REFERENCES Users(UserId)
);

-- Bảng UserViolations (Vi phạm của người dùng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'UserViolations')
CREATE TABLE UserViolations (
    ViolationId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    ViolationType NVARCHAR(50) NOT NULL,
    Description NVARCHAR(500),
    Penalty NVARCHAR(50),
    PenaltyExpiresAt DATETIME,
    IssuedBy INT,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (IssuedBy) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- 10. SEARCH & ACTIVITY
-- =====================================================

-- Bảng SearchHistory (Lịch sử tìm kiếm)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SearchHistory')
CREATE TABLE SearchHistory (
    SearchId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    SearchQuery NVARCHAR(255) NOT NULL,
    SearchType NVARCHAR(20) DEFAULT 'all',
    ResultCount INT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE
);

-- Bảng ActivityLog (Nhật ký hoạt động)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ActivityLog')
CREATE TABLE ActivityLog (
    LogId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    ActivityType NVARCHAR(50) NOT NULL,
    EntityType NVARCHAR(50),
    EntityId INT,
    Description NVARCHAR(500),
    IpAddress NVARCHAR(50),
    UserAgent NVARCHAR(500),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- 11. MEDIA STORAGE
-- =====================================================

-- Bảng MediaFiles (Quản lý file media tập trung)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'MediaFiles')
CREATE TABLE MediaFiles (
    FileId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    FileName NVARCHAR(255) NOT NULL,
    OriginalName NVARCHAR(255),
    FileType NVARCHAR(50) NOT NULL,
    MimeType NVARCHAR(100),
    FileSize BIGINT NOT NULL,
    FileUrl NVARCHAR(500) NOT NULL,
    ThumbnailUrl NVARCHAR(500),
    Width INT,
    Height INT,
    Duration INT,
    StorageProvider NVARCHAR(50) DEFAULT 'local',
    IsPublic BIT DEFAULT 1,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- 12. ADMIN & SYSTEM
-- =====================================================

-- Bảng AdminUsers (Quản trị viên)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AdminUsers')
CREATE TABLE AdminUsers (
    AdminId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL UNIQUE,
    Role NVARCHAR(50) NOT NULL,
    Permissions NVARCHAR(MAX),
    IsActive BIT NOT NULL DEFAULT 1,
    RevokedAt DATETIME,
    CreatedBy INT,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (CreatedBy) REFERENCES Users(UserId)
);

-- Bảng SystemSettings (Cài đặt hệ thống)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SystemSettings')
CREATE TABLE SystemSettings (
    SettingId INT IDENTITY(1,1) PRIMARY KEY,
    SettingKey NVARCHAR(100) NOT NULL UNIQUE,
    SettingValue NVARCHAR(MAX),
    Description NVARCHAR(500),
    UpdatedBy INT,
    UpdatedAt DATETIME DEFAULT GETDATE()
);

-- Bảng AuditLog (Nhật ký kiểm toán admin)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AuditLog')
CREATE TABLE AuditLog (
    AuditId INT IDENTITY(1,1) PRIMARY KEY,
    AdminId INT NOT NULL,
    Action NVARCHAR(100) NOT NULL,
    EntityType NVARCHAR(50),
    EntityId INT,
    OldValue NVARCHAR(MAX),
    NewValue NVARCHAR(MAX),
    IpAddress NVARCHAR(50),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (AdminId) REFERENCES AdminUsers(AdminId)
);
GO

-- =====================================================
-- 13. GALAXY VIDEO (TikTok-like feature)
-- =====================================================

-- Bảng Videos
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Videos')
CREATE TABLE Videos (
    VideoId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    VideoUrl NVARCHAR(500) NOT NULL,
    ThumbnailUrl NVARCHAR(500),
    Caption NVARCHAR(500),
    MusicName NVARCHAR(200) DEFAULT N'Nhạc gốc',
    Hashtags NVARCHAR(500),
    ViewCount INT DEFAULT 0,
    ShareCount INT DEFAULT 0,
    Duration INT DEFAULT 0,
    IsActive BIT DEFAULT 1,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng VideoLikes
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'VideoLikes')
CREATE TABLE VideoLikes (
    LikeId INT IDENTITY(1,1) PRIMARY KEY,
    VideoId INT NOT NULL,
    UserId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (VideoId) REFERENCES Videos(VideoId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    CONSTRAINT UQ_VideoLike UNIQUE (VideoId, UserId)
);

-- Bảng VideoComments
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'VideoComments')
CREATE TABLE VideoComments (
    CommentId INT IDENTITY(1,1) PRIMARY KEY,
    VideoId INT NOT NULL,
    UserId INT NOT NULL,
    Content NVARCHAR(500) NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (VideoId) REFERENCES Videos(VideoId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng VideoSaves (Video yêu thích)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'VideoSaves')
CREATE TABLE VideoSaves (
    SaveId INT IDENTITY(1,1) PRIMARY KEY,
    VideoId INT NOT NULL,
    UserId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (VideoId) REFERENCES Videos(VideoId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    CONSTRAINT UQ_VideoSave UNIQUE (VideoId, UserId)
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'VideoViewDedup')
CREATE TABLE VideoViewDedup (
    VideoId INT NOT NULL,
    UserId INT NOT NULL,
    ViewDate DATE NOT NULL,
    CreatedAt DATETIME2(3) DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY (VideoId, UserId, ViewDate),
    FOREIGN KEY (VideoId) REFERENCES Videos(VideoId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng UserFollows (Theo dõi người dùng cho Video)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'UserFollows')
CREATE TABLE UserFollows (
    FollowId INT IDENTITY(1,1) PRIMARY KEY,
    FollowerId INT NOT NULL,
    FollowingId INT NOT NULL,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (FollowerId) REFERENCES Users(UserId),
    FOREIGN KEY (FollowingId) REFERENCES Users(UserId),
    CONSTRAINT UQ_UserFollow UNIQUE (FollowerId, FollowingId)
);
GO

-- =====================================================
-- 14. WALLET & MONETIZATION SYSTEM
-- =====================================================

-- Bảng Wallets (Ví người dùng)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Wallets')
CREATE TABLE Wallets (
    WalletId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL UNIQUE,
    Balance DECIMAL(18,2) DEFAULT 0,
    PendingBalance DECIMAL(18,2) DEFAULT 0,
    TotalEarned DECIMAL(18,2) DEFAULT 0,
    TotalSpent DECIMAL(18,2) DEFAULT 0,
    Currency NVARCHAR(10) DEFAULT 'COIN',
    IsLocked BIT DEFAULT 0,
    LockedReason NVARCHAR(255),
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng Transactions (Lịch sử giao dịch)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Transactions')
CREATE TABLE Transactions (
    TransactionId INT IDENTITY(1,1) PRIMARY KEY,
    WalletId INT NOT NULL,
    UserId INT NOT NULL,
    Type NVARCHAR(50) NOT NULL,
    Amount DECIMAL(18,2) NOT NULL,
    Fee DECIMAL(18,2) DEFAULT 0,
    NetAmount DECIMAL(18,2) NOT NULL,
    BalanceBefore DECIMAL(18,2),
    BalanceAfter DECIMAL(18,2),
    Status NVARCHAR(20) DEFAULT 'completed',
    ReferenceType NVARCHAR(50),
    ReferenceId INT,
    Description NVARCHAR(500),
    PaymentMethod NVARCHAR(50),
    PaymentTransactionId NVARCHAR(255),
    Metadata NVARCHAR(MAX),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (WalletId) REFERENCES Wallets(WalletId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId)
);

-- Bảng PayoutRequests (Yêu cầu rút tiền)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PayoutRequests')
CREATE TABLE PayoutRequests (
    PayoutId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    WalletId INT NOT NULL,
    Amount DECIMAL(18,2) NOT NULL,
    Fee DECIMAL(18,2) DEFAULT 0,
    NetAmount DECIMAL(18,2) NOT NULL,
    BankName NVARCHAR(512),
    BankAccount NVARCHAR(512),
    AccountHolder NVARCHAR(512),
    Status NVARCHAR(20) DEFAULT 'pending',
    ReviewedBy INT,
    ReviewedAt DATETIME,
    ProcessedAt DATETIME,
    RejectReason NVARCHAR(500),
    TransactionRef NVARCHAR(255),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (WalletId) REFERENCES Wallets(WalletId),
    FOREIGN KEY (ReviewedBy) REFERENCES Users(UserId)
);

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.PayoutRequests')
      AND name = 'CK_PayoutRequests_EncryptedBankData'
)
AND NOT EXISTS (
    SELECT 1 FROM PayoutRequests
    WHERE BankName NOT LIKE 'enc:v1:%'
       OR BankAccount NOT LIKE 'enc:v1:%'
       OR AccountHolder NOT LIKE 'enc:v1:%'
)
    ALTER TABLE PayoutRequests ADD CONSTRAINT CK_PayoutRequests_EncryptedBankData
    CHECK (
      (BankName IS NULL AND BankAccount IS NULL AND AccountHolder IS NULL)
      OR (
        BankName LIKE 'enc:v1:%'
        AND BankAccount LIKE 'enc:v1:%'
        AND AccountHolder LIKE 'enc:v1:%'
      )
    );

IF NOT EXISTS (
    SELECT * FROM sys.indexes
    WHERE object_id = OBJECT_ID('PayoutRequests')
      AND name = 'UX_PayoutRequests_TransactionRef'
)
CREATE UNIQUE INDEX UX_PayoutRequests_TransactionRef
    ON PayoutRequests (TransactionRef)
    WHERE TransactionRef IS NOT NULL;
GO

-- =====================================================
-- 15. VIRTUAL GIFTS
-- =====================================================

-- Bảng GiftItems (Danh sách quà)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'GiftItems')
CREATE TABLE GiftItems (
    GiftId INT IDENTITY(1,1) PRIMARY KEY,
    Name NVARCHAR(100) NOT NULL,
    Icon NVARCHAR(255),
    Animation NVARCHAR(255),
    Price DECIMAL(18,2) NOT NULL,
    Category NVARCHAR(50),
    IsActive BIT DEFAULT 1,
    SortOrder INT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE()
);

-- Bảng GiftTransactions (Lịch sử tặng quà)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'GiftTransactions')
CREATE TABLE GiftTransactions (
    GiftTransactionId INT IDENTITY(1,1) PRIMARY KEY,
    SenderId INT NOT NULL,
    ReceiverId INT NOT NULL,
    GiftId INT NOT NULL,
    Quantity INT DEFAULT 1,
    TotalAmount DECIMAL(18,2) NOT NULL,
    PlatformFee DECIMAL(18,2) DEFAULT 0,
    ReceiverAmount DECIMAL(18,2) NOT NULL,
    PostId INT,
    LiveStreamId INT,
    Message NVARCHAR(255),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (SenderId) REFERENCES Users(UserId),
    FOREIGN KEY (ReceiverId) REFERENCES Users(UserId),
    FOREIGN KEY (GiftId) REFERENCES GiftItems(GiftId)
);
GO

-- =====================================================
-- 16. PREMIUM SUBSCRIPTION
-- =====================================================

-- Bảng PremiumPlans (Các gói premium)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PremiumPlans')
CREATE TABLE PremiumPlans (
    PlanId INT IDENTITY(1,1) PRIMARY KEY,
    Name NVARCHAR(100) NOT NULL,
    Description NVARCHAR(500),
    Price DECIMAL(18,2) NOT NULL,
    Duration INT NOT NULL,
    Features NVARCHAR(MAX),
    IsActive BIT DEFAULT 1,
    CreatedAt DATETIME DEFAULT GETDATE()
);

-- Bảng UserSubscriptions (Đăng ký của user)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'UserSubscriptions')
CREATE TABLE UserSubscriptions (
    SubscriptionId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    PlanId INT NOT NULL,
    Status NVARCHAR(20) DEFAULT 'active',
    StartDate DATETIME NOT NULL,
    EndDate DATETIME NOT NULL,
    AutoRenew BIT DEFAULT 1,
    PaymentMethod NVARCHAR(50),
    LastPaymentDate DATETIME,
    NextPaymentDate DATETIME,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (PlanId) REFERENCES PremiumPlans(PlanId)
);
GO

-- =====================================================
-- 17. ADVERTISING SYSTEM
-- =====================================================

-- Bảng AdCampaigns (Chiến dịch quảng cáo)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AdCampaigns')
CREATE TABLE AdCampaigns (
    CampaignId INT IDENTITY(1,1) PRIMARY KEY,
    AdvertiserId INT NOT NULL,
    Name NVARCHAR(255) NOT NULL,
    Type NVARCHAR(50) NOT NULL,
    Status NVARCHAR(20) DEFAULT 'draft',
    Budget DECIMAL(18,2) NOT NULL,
    SpentAmount DECIMAL(18,4) DEFAULT 0,
    DailyBudget DECIMAL(18,2),
    BidAmount DECIMAL(18,2),
    BidType NVARCHAR(20) DEFAULT 'cpc',
    StartDate DATETIME,
    EndDate DATETIME,
    TargetAudience NVARCHAR(MAX),
    ReviewedBy INT,
    ReviewedAt DATETIME,
    RejectReason NVARCHAR(500),
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (AdvertiserId) REFERENCES Users(UserId),
    FOREIGN KEY (ReviewedBy) REFERENCES Users(UserId)
);

-- Bảng AdCreatives (Nội dung quảng cáo)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AdCreatives')
CREATE TABLE AdCreatives (
    CreativeId INT IDENTITY(1,1) PRIMARY KEY,
    CampaignId INT NOT NULL,
    Type NVARCHAR(50) NOT NULL,
    Title NVARCHAR(255),
    Description NVARCHAR(1000),
    MediaUrl NVARCHAR(500),
    DestinationUrl NVARCHAR(500),
    CallToAction NVARCHAR(50),
    IsActive BIT DEFAULT 1,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (CampaignId) REFERENCES AdCampaigns(CampaignId) ON DELETE CASCADE
);

-- Bảng AdStats (Thống kê quảng cáo)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AdStats')
CREATE TABLE AdStats (
    StatId INT IDENTITY(1,1) PRIMARY KEY,
    CampaignId INT NOT NULL,
    Date DATE NOT NULL,
    Impressions INT DEFAULT 0,
    Clicks INT DEFAULT 0,
    Conversions INT DEFAULT 0,
    Spend DECIMAL(18,4) DEFAULT 0,
    FOREIGN KEY (CampaignId) REFERENCES AdCampaigns(CampaignId) ON DELETE CASCADE,
    UNIQUE (CampaignId, Date)
);

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AdEventDedup')
CREATE TABLE AdEventDedup (
    EventId BIGINT IDENTITY(1,1) PRIMARY KEY,
    CreativeId INT NOT NULL,
    UserId INT NOT NULL,
    EventType NVARCHAR(10) NOT NULL,
    EventDate DATE NOT NULL,
    CreatedAt DATETIME2(3) DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_AdEventDedup_EventType CHECK (EventType IN ('view', 'click')),
    FOREIGN KEY (CreativeId) REFERENCES AdCreatives(CreativeId) ON DELETE CASCADE,
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    UNIQUE (CreativeId, UserId, EventType, EventDate)
);

-- Bảng BoostedPosts (Bài viết được boost)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'BoostedPosts')
CREATE TABLE BoostedPosts (
    BoostId INT IDENTITY(1,1) PRIMARY KEY,
    PostId INT NOT NULL,
    UserId INT NOT NULL,
    CampaignId INT,
    Budget DECIMAL(18,2) NOT NULL,
    SpentAmount DECIMAL(18,2) DEFAULT 0,
    Duration INT NOT NULL,
    StartTime DATETIME DEFAULT GETDATE(),
    EndTime DATETIME,
    Status NVARCHAR(20) DEFAULT 'active',
    ReachCount INT DEFAULT 0,
    EngagementCount INT DEFAULT 0,
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (PostId) REFERENCES Posts(PostId),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (CampaignId) REFERENCES AdCampaigns(CampaignId)
);

-- Bảng SystemAds (Quảng cáo hệ thống - Admin tạo)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SystemAds')
CREATE TABLE SystemAds (
    AdId INT IDENTITY(1,1) PRIMARY KEY,
    Title NVARCHAR(255) NOT NULL,
    Content NVARCHAR(MAX) NOT NULL,
    ImageUrl NVARCHAR(500),
    LinkUrl NVARCHAR(500),
    Position NVARCHAR(50) DEFAULT 'feed',
    Priority INT DEFAULT 1,
    StartDate DATETIME DEFAULT GETDATE(),
    EndDate DATETIME,
    Status NVARCHAR(20) DEFAULT 'active',
    Views INT DEFAULT 0,
    Clicks INT DEFAULT 0,
    CreatedBy INT,
    CreatedAt DATETIME DEFAULT GETDATE(),
    UpdatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (CreatedBy) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- 18. ESCROW & FRAUD DETECTION
-- =====================================================

-- Bảng EscrowTransactions (Giao dịch trung gian)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'EscrowTransactions')
CREATE TABLE EscrowTransactions (
    EscrowId INT IDENTITY(1,1) PRIMARY KEY,
    BuyerId INT NOT NULL,
    SellerId INT NOT NULL,
    Amount DECIMAL(18,2) NOT NULL,
    Fee DECIMAL(18,2) DEFAULT 0,
    Status NVARCHAR(20) DEFAULT 'holding',
    ItemType NVARCHAR(50),
    ItemId INT,
    ItemDescription NVARCHAR(500),
    HoldUntil DATETIME,
    ReleasedAt DATETIME,
    ReleasedBy INT,
    DisputeReason NVARCHAR(500),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (BuyerId) REFERENCES Users(UserId),
    FOREIGN KEY (SellerId) REFERENCES Users(UserId),
    FOREIGN KEY (ReleasedBy) REFERENCES Users(UserId)
);

-- Bảng FraudAlerts (Cảnh báo gian lận)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'FraudAlerts')
CREATE TABLE FraudAlerts (
    AlertId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL,
    WalletId INT,
    TransactionId INT,
    AlertType NVARCHAR(50) NOT NULL,
    Severity NVARCHAR(20) DEFAULT 'medium',
    Description NVARCHAR(1000),
    RiskScore INT,
    Status NVARCHAR(20) DEFAULT 'pending',
    ReviewedBy INT,
    ReviewedAt DATETIME,
    Resolution NVARCHAR(500),
    AutoAction NVARCHAR(50),
    CreatedAt DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (UserId) REFERENCES Users(UserId),
    FOREIGN KEY (WalletId) REFERENCES Wallets(WalletId),
    FOREIGN KEY (TransactionId) REFERENCES Transactions(TransactionId),
    FOREIGN KEY (ReviewedBy) REFERENCES Users(UserId)
);
GO

-- =====================================================
-- INDEXES FOR PERFORMANCE
-- =====================================================

-- Users
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Users_Email')
    CREATE INDEX IX_Users_Email ON Users(Email);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Users_Username')
    CREATE INDEX IX_Users_Username ON Users(Username);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Users_IsOnline')
    CREATE INDEX IX_Users_IsOnline ON Users(IsOnline);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Users_CreatedAt')
    CREATE INDEX IX_Users_CreatedAt ON Users(CreatedAt DESC);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Users_FullName_Search')
    CREATE INDEX IX_Users_FullName_Search ON Users(FullName);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Users_TimedSuspension')
    CREATE INDEX IX_Users_TimedSuspension ON Users(IsActive, SuspendedUntil);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_AdminUsers_ActiveRole')
    CREATE INDEX IX_AdminUsers_ActiveRole ON AdminUsers(IsActive, Role, AdminId);

-- Posts
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Posts_UserId')
    CREATE INDEX IX_Posts_UserId ON Posts(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Posts_CreatedAt')
    CREATE INDEX IX_Posts_CreatedAt ON Posts(CreatedAt DESC);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Posts_Privacy')
    CREATE INDEX IX_Posts_Privacy ON Posts(Privacy);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Posts_IsDeleted')
    CREATE INDEX IX_Posts_IsDeleted ON Posts(IsDeleted);

-- Reactions & Likes
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Reactions_PostId')
    CREATE INDEX IX_Reactions_PostId ON Reactions(PostId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Reactions_CommentId')
    CREATE INDEX IX_Reactions_CommentId ON Reactions(CommentId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Reactions_UserId')
    CREATE INDEX IX_Reactions_UserId ON Reactions(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Likes_PostId')
    CREATE INDEX IX_Likes_PostId ON Likes(PostId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Likes_UserId')
    CREATE INDEX IX_Likes_UserId ON Likes(UserId);

-- Comments
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Comments_PostId')
    CREATE INDEX IX_Comments_PostId ON Comments(PostId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Comments_UserId')
    CREATE INDEX IX_Comments_UserId ON Comments(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Comments_ParentCommentId')
    CREATE INDEX IX_Comments_ParentCommentId ON Comments(ParentCommentId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Comments_CreatedAt')
    CREATE INDEX IX_Comments_CreatedAt ON Comments(CreatedAt DESC);

-- Friendships & Followers
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Friendships_RequesterId')
    CREATE INDEX IX_Friendships_RequesterId ON Friendships(RequesterId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Friendships_AddresseeId')
    CREATE INDEX IX_Friendships_AddresseeId ON Friendships(AddresseeId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Friendships_Status')
    CREATE INDEX IX_Friendships_Status ON Friendships(Status);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Followers_FollowerId')
    CREATE INDEX IX_Followers_FollowerId ON Followers(FollowerId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Followers_FollowingId')
    CREATE INDEX IX_Followers_FollowingId ON Followers(FollowingId);

-- Messages & Conversations
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Messages_ConversationId')
    CREATE INDEX IX_Messages_ConversationId ON Messages(ConversationId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Messages_SenderId')
    CREATE INDEX IX_Messages_SenderId ON Messages(SenderId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Messages_CreatedAt')
    CREATE INDEX IX_Messages_CreatedAt ON Messages(CreatedAt DESC);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_ConversationParticipants_UserId')
    CREATE INDEX IX_ConversationParticipants_UserId ON ConversationParticipants(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_ConversationParticipants_ConversationId')
    CREATE INDEX IX_ConversationParticipants_ConversationId ON ConversationParticipants(ConversationId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_MessageReactions_MessageId')
    CREATE INDEX IX_MessageReactions_MessageId ON MessageReactions(MessageId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_MessageReadStatus_MessageId')
    CREATE INDEX IX_MessageReadStatus_MessageId ON MessageReadStatus(MessageId);

-- Notifications
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Notifications_UserId')
    CREATE INDEX IX_Notifications_UserId ON Notifications(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Notifications_IsRead')
    CREATE INDEX IX_Notifications_IsRead ON Notifications(UserId, IsRead);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Notifications_CreatedAt')
    CREATE INDEX IX_Notifications_CreatedAt ON Notifications(CreatedAt DESC);

-- Stories
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Stories_UserId')
    CREATE INDEX IX_Stories_UserId ON Stories(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Stories_ExpiresAt')
    CREATE INDEX IX_Stories_ExpiresAt ON Stories(ExpiresAt);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Stories_CreatedAt')
    CREATE INDEX IX_Stories_CreatedAt ON Stories(CreatedAt DESC);

-- Hashtags
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Hashtags_Name')
    CREATE INDEX IX_Hashtags_Name ON Hashtags(Name);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_PostHashtags_HashtagId')
    CREATE INDEX IX_PostHashtags_HashtagId ON PostHashtags(HashtagId);

-- Search & Activity
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_SearchHistory_UserId')
    CREATE INDEX IX_SearchHistory_UserId ON SearchHistory(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_ActivityLog_UserId')
    CREATE INDEX IX_ActivityLog_UserId ON ActivityLog(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_ActivityLog_CreatedAt')
    CREATE INDEX IX_ActivityLog_CreatedAt ON ActivityLog(CreatedAt DESC);

-- Media
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_MediaFiles_UserId')
    CREATE INDEX IX_MediaFiles_UserId ON MediaFiles(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_MediaFiles_FileType')
    CREATE INDEX IX_MediaFiles_FileType ON MediaFiles(FileType);

-- Videos
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Videos_UserId')
    CREATE INDEX IX_Videos_UserId ON Videos(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Videos_CreatedAt')
    CREATE INDEX IX_Videos_CreatedAt ON Videos(CreatedAt DESC);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_VideoLikes_VideoId')
    CREATE INDEX IX_VideoLikes_VideoId ON VideoLikes(VideoId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_VideoComments_VideoId')
    CREATE INDEX IX_VideoComments_VideoId ON VideoComments(VideoId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_VideoSaves_UserId')
    CREATE INDEX IX_VideoSaves_UserId ON VideoSaves(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_UserFollows_FollowerId')
    CREATE INDEX IX_UserFollows_FollowerId ON UserFollows(FollowerId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_UserFollows_FollowingId')
    CREATE INDEX IX_UserFollows_FollowingId ON UserFollows(FollowingId);

-- Wallet & Transactions
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Wallets_UserId')
    CREATE INDEX IX_Wallets_UserId ON Wallets(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Transactions_UserId')
    CREATE INDEX IX_Transactions_UserId ON Transactions(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Transactions_Type')
    CREATE INDEX IX_Transactions_Type ON Transactions(Type);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Transactions_Status')
    CREATE INDEX IX_Transactions_Status ON Transactions(Status);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_Transactions_CreatedAt')
    CREATE INDEX IX_Transactions_CreatedAt ON Transactions(CreatedAt DESC);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_PayoutRequests_Status')
    CREATE INDEX IX_PayoutRequests_Status ON PayoutRequests(Status);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_GiftTransactions_SenderId')
    CREATE INDEX IX_GiftTransactions_SenderId ON GiftTransactions(SenderId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_GiftTransactions_ReceiverId')
    CREATE INDEX IX_GiftTransactions_ReceiverId ON GiftTransactions(ReceiverId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_UserSubscriptions_UserId')
    CREATE INDEX IX_UserSubscriptions_UserId ON UserSubscriptions(UserId);

-- Ads
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_AdCampaigns_AdvertiserId')
    CREATE INDEX IX_AdCampaigns_AdvertiserId ON AdCampaigns(AdvertiserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_AdCampaigns_Status')
    CREATE INDEX IX_AdCampaigns_Status ON AdCampaigns(Status);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_BoostedPosts_PostId')
    CREATE INDEX IX_BoostedPosts_PostId ON BoostedPosts(PostId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_SystemAds_Status')
    CREATE INDEX IX_SystemAds_Status ON SystemAds(Status);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_SystemAds_Position')
    CREATE INDEX IX_SystemAds_Position ON SystemAds(Position);

-- Fraud
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_FraudAlerts_UserId')
    CREATE INDEX IX_FraudAlerts_UserId ON FraudAlerts(UserId);
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_FraudAlerts_Status')
    CREATE INDEX IX_FraudAlerts_Status ON FraudAlerts(Status);
GO

-- =====================================================
-- STORED PROCEDURES
-- =====================================================

-- Procedure: Lấy News Feed
IF OBJECT_ID('sp_GetNewsFeed', 'P') IS NOT NULL DROP PROCEDURE sp_GetNewsFeed;
GO
CREATE PROCEDURE sp_GetNewsFeed
    @UserId INT,
    @PageNumber INT = 1,
    @PageSize INT = 10
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Offset INT = (@PageNumber - 1) * @PageSize;
    
    SELECT 
        p.PostId, p.Content, p.Privacy, p.Location, p.Feeling,
        p.ShareCount, p.ViewCount, p.CreatedAt, p.UpdatedAt,
        u.UserId, u.FullName, u.Username, u.Avatar,
        (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
        (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount,
        (SELECT TOP 1 ReactionType FROM Reactions WHERE PostId = p.PostId AND UserId = @UserId) as UserReaction
    FROM Posts p
    INNER JOIN Users u ON p.UserId = u.UserId
    WHERE p.IsDeleted = 0
        AND (
            p.UserId = @UserId
            OR (p.Privacy = 'public')
            OR (p.Privacy = 'friends' AND EXISTS(
                SELECT 1 FROM Friendships 
                WHERE Status = 'accepted' 
                AND ((RequesterId = @UserId AND AddresseeId = p.UserId)
                    OR (RequesterId = p.UserId AND AddresseeId = @UserId))
            ))
        )
        AND p.UserId NOT IN (SELECT BlockedUserId FROM BlockedUsers WHERE UserId = @UserId)
        AND p.PostId NOT IN (SELECT PostId FROM HiddenPosts WHERE UserId = @UserId)
    ORDER BY p.CreatedAt DESC
    OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
END
GO

-- Procedure: Lấy danh sách bạn bè
IF OBJECT_ID('sp_GetFriends', 'P') IS NOT NULL DROP PROCEDURE sp_GetFriends;
GO
CREATE PROCEDURE sp_GetFriends
    @UserId INT
AS
BEGIN
    SET NOCOUNT ON;
    
    SELECT 
        u.UserId, u.FullName, u.Username, u.Avatar, u.IsOnline, u.LastSeen,
        f.CreatedAt as FriendsSince
    FROM Users u
    INNER JOIN Friendships f ON (
        (f.RequesterId = u.UserId AND f.AddresseeId = @UserId)
        OR (f.AddresseeId = u.UserId AND f.RequesterId = @UserId)
    )
    WHERE f.Status = 'accepted' AND u.UserId != @UserId
    ORDER BY u.FullName;
END
GO

-- Procedure: Lấy số bạn chung
IF OBJECT_ID('sp_GetMutualFriendsCount', 'P') IS NOT NULL DROP PROCEDURE sp_GetMutualFriendsCount;
GO
CREATE PROCEDURE sp_GetMutualFriendsCount
    @UserId1 INT,
    @UserId2 INT
AS
BEGIN
    SET NOCOUNT ON;
    
    SELECT COUNT(*) as MutualFriendsCount
    FROM (
        SELECT CASE WHEN RequesterId = @UserId1 THEN AddresseeId ELSE RequesterId END as FriendId
        FROM Friendships WHERE Status = 'accepted' AND (RequesterId = @UserId1 OR AddresseeId = @UserId1)
    ) f1
    INNER JOIN (
        SELECT CASE WHEN RequesterId = @UserId2 THEN AddresseeId ELSE RequesterId END as FriendId
        FROM Friendships WHERE Status = 'accepted' AND (RequesterId = @UserId2 OR AddresseeId = @UserId2)
    ) f2 ON f1.FriendId = f2.FriendId;
END
GO

-- Procedure: Lấy tin nhắn cuộc trò chuyện
IF OBJECT_ID('sp_GetConversationMessages', 'P') IS NOT NULL DROP PROCEDURE sp_GetConversationMessages;
GO
CREATE PROCEDURE sp_GetConversationMessages
    @ConversationId INT,
    @UserId INT,
    @PageNumber INT = 1,
    @PageSize INT = 50
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Offset INT = (@PageNumber - 1) * @PageSize;
    
    UPDATE Messages SET IsRead = 1 
    WHERE ConversationId = @ConversationId AND SenderId != @UserId AND IsRead = 0;
    
    SELECT 
        m.MessageId, m.Content, m.MessageType, m.IsEdited, m.IsRead, m.CreatedAt,
        m.ReplyToMessageId,
        u.UserId, u.FullName, u.Avatar,
        rm.Content as ReplyToContent, ru.FullName as ReplyToUser
    FROM Messages m
    INNER JOIN Users u ON m.SenderId = u.UserId
    LEFT JOIN Messages rm ON m.ReplyToMessageId = rm.MessageId
    LEFT JOIN Users ru ON rm.SenderId = ru.UserId
    WHERE m.ConversationId = @ConversationId AND m.IsDeleted = 0
    ORDER BY m.CreatedAt DESC
    OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
END
GO

-- Procedure: Tạo thông báo
IF OBJECT_ID('sp_CreateNotification', 'P') IS NOT NULL DROP PROCEDURE sp_CreateNotification;
GO
CREATE PROCEDURE sp_CreateNotification
    @UserId INT,
    @ActorId INT,
    @Type NVARCHAR(50),
    @EntityType NVARCHAR(50),
    @EntityId INT,
    @Content NVARCHAR(500)
AS
BEGIN
    SET NOCOUNT ON;
    IF @UserId != @ActorId
    BEGIN
        INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content)
        VALUES (@UserId, @ActorId, @Type, @EntityType, @EntityId, @Content);
    END
END
GO

-- Procedure: Xóa story hết hạn
IF OBJECT_ID('sp_CleanupExpiredStories', 'P') IS NOT NULL DROP PROCEDURE sp_CleanupExpiredStories;
GO
CREATE PROCEDURE sp_CleanupExpiredStories
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Stories SET IsDeleted = 1 WHERE ExpiresAt < GETDATE() AND IsDeleted = 0;
END
GO

-- Procedure: Thống kê người dùng
IF OBJECT_ID('sp_GetUserStats', 'P') IS NOT NULL DROP PROCEDURE sp_GetUserStats;
GO
CREATE PROCEDURE sp_GetUserStats
    @UserId INT
AS
BEGIN
    SET NOCOUNT ON;
    
    SELECT
        (SELECT COUNT(*) FROM Posts WHERE UserId = @UserId AND IsDeleted = 0) as PostCount,
        (SELECT COUNT(*) FROM Friendships WHERE Status = 'accepted' AND (RequesterId = @UserId OR AddresseeId = @UserId)) as FriendCount,
        (SELECT COUNT(*) FROM Followers WHERE FollowingId = @UserId) as FollowerCount,
        (SELECT COUNT(*) FROM Followers WHERE FollowerId = @UserId) as FollowingCount,
        (SELECT COUNT(*) FROM Reactions r INNER JOIN Posts p ON r.PostId = p.PostId WHERE p.UserId = @UserId) as TotalReactions;
END
GO

-- Procedure: Gợi ý bạn bè
IF OBJECT_ID('sp_GetFriendSuggestions', 'P') IS NOT NULL DROP PROCEDURE sp_GetFriendSuggestions;
GO
CREATE PROCEDURE sp_GetFriendSuggestions
    @UserId INT,
    @Limit INT = 10
AS
BEGIN
    SET NOCOUNT ON;
    
    DECLARE @FriendIds TABLE (FriendId INT);
    INSERT INTO @FriendIds
    SELECT CASE WHEN RequesterId = @UserId THEN AddresseeId ELSE RequesterId END
    FROM Friendships 
    WHERE Status = 'accepted' AND (RequesterId = @UserId OR AddresseeId = @UserId);
    
    SELECT TOP (@Limit)
        u.UserId, u.FullName, u.Username, u.Avatar, u.Bio,
        COUNT(DISTINCT mf.FriendId) as MutualFriendsCount
    FROM Users u
    LEFT JOIN (
        SELECT CASE WHEN RequesterId IN (SELECT FriendId FROM @FriendIds) THEN AddresseeId ELSE RequesterId END as FriendId,
               CASE WHEN RequesterId IN (SELECT FriendId FROM @FriendIds) THEN RequesterId ELSE AddresseeId END as MutualFriend
        FROM Friendships 
        WHERE Status = 'accepted'
    ) mf ON u.UserId = mf.FriendId AND mf.MutualFriend IN (SELECT FriendId FROM @FriendIds)
    WHERE u.UserId != @UserId 
        AND u.UserId NOT IN (SELECT FriendId FROM @FriendIds)
        AND u.UserId NOT IN (SELECT BlockedUserId FROM BlockedUsers WHERE UserId = @UserId)
        AND u.UserId NOT IN (SELECT AddresseeId FROM Friendships WHERE RequesterId = @UserId AND Status = 'pending')
        AND u.IsActive = 1
    GROUP BY u.UserId, u.FullName, u.Username, u.Avatar, u.Bio
    ORDER BY MutualFriendsCount DESC, NEWID();
END
GO

-- Procedure: Tìm kiếm người dùng
IF OBJECT_ID('sp_SearchUsers', 'P') IS NOT NULL DROP PROCEDURE sp_SearchUsers;
GO
CREATE PROCEDURE sp_SearchUsers
    @UserId INT,
    @Query NVARCHAR(100),
    @Limit INT = 20
AS
BEGIN
    SET NOCOUNT ON;
    
    SELECT TOP (@Limit)
        u.UserId, u.FullName, u.Username, u.Avatar, u.Bio,
        CASE WHEN f.FriendshipId IS NOT NULL AND f.Status = 'accepted' THEN 1 ELSE 0 END as IsFriend,
        CASE WHEN f.FriendshipId IS NOT NULL AND f.Status = 'pending' THEN 1 ELSE 0 END as IsPending
    FROM Users u
    LEFT JOIN Friendships f ON (
        (f.RequesterId = @UserId AND f.AddresseeId = u.UserId)
        OR (f.AddresseeId = @UserId AND f.RequesterId = u.UserId)
    )
    WHERE u.IsActive = 1 
        AND u.UserId != @UserId
        AND (u.FullName LIKE '%' + @Query + '%' OR u.Username LIKE '%' + @Query + '%')
        AND u.UserId NOT IN (SELECT BlockedUserId FROM BlockedUsers WHERE UserId = @UserId)
    ORDER BY 
        CASE WHEN u.FullName LIKE @Query + '%' THEN 0 
             WHEN u.Username LIKE @Query + '%' THEN 1 
             ELSE 2 END,
        u.FullName;
END
GO

-- Procedure: Cập nhật LastActivityAt
IF OBJECT_ID('sp_UpdateUserActivity', 'P') IS NOT NULL DROP PROCEDURE sp_UpdateUserActivity;
GO
CREATE PROCEDURE sp_UpdateUserActivity
    @UserId INT
AS
BEGIN
    UPDATE Users SET LastActivityAt = GETDATE() WHERE UserId = @UserId;
END
GO

-- Procedure: Lấy danh sách user không hoạt động
IF OBJECT_ID('sp_GetInactiveUsers', 'P') IS NOT NULL DROP PROCEDURE sp_GetInactiveUsers;
GO
CREATE PROCEDURE sp_GetInactiveUsers
    @DaysInactive INT = 30
AS
BEGIN
    SET NOCOUNT ON;
    
    SELECT 
        u.UserId, u.Email, u.FullName, u.Username, u.LastActivityAt, u.LastSeen, u.CreatedAt,
        DATEDIFF(DAY, u.LastActivityAt, GETDATE()) AS DaysInactive,
        (SELECT COUNT(*) FROM Posts WHERE UserId = u.UserId) AS PostCount,
        (SELECT COUNT(*) FROM Comments WHERE UserId = u.UserId) AS CommentCount,
        (SELECT COUNT(*) FROM Reactions WHERE UserId = u.UserId) AS ReactionCount,
        (SELECT COUNT(*) FROM Messages WHERE SenderId = u.UserId) AS MessageCount
    FROM Users u
    WHERE u.IsActive = 1
        AND DATEDIFF(DAY, u.LastActivityAt, GETDATE()) >= @DaysInactive
        AND NOT EXISTS (SELECT 1 FROM Posts WHERE UserId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
        AND NOT EXISTS (SELECT 1 FROM Comments WHERE UserId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
        AND NOT EXISTS (SELECT 1 FROM Reactions WHERE UserId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
        AND NOT EXISTS (SELECT 1 FROM Messages WHERE SenderId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
    ORDER BY DaysInactive DESC;
END
GO

-- Procedure: Xóa user và tất cả dữ liệu liên quan
IF OBJECT_ID('sp_DeleteUserCompletely', 'P') IS NOT NULL DROP PROCEDURE sp_DeleteUserCompletely;
GO
CREATE PROCEDURE sp_DeleteUserCompletely
    @UserId INT
AS
BEGIN
    SET NOCOUNT ON;
    BEGIN TRANSACTION;
    
    BEGIN TRY
        DELETE FROM Reactions WHERE UserId = @UserId;
        DELETE FROM Comments WHERE UserId = @UserId;
        DELETE FROM PostMedia WHERE PostId IN (SELECT PostId FROM Posts WHERE UserId = @UserId);
        DELETE FROM Reactions WHERE PostId IN (SELECT PostId FROM Posts WHERE UserId = @UserId);
        DELETE FROM Comments WHERE PostId IN (SELECT PostId FROM Posts WHERE UserId = @UserId);
        DELETE FROM Posts WHERE UserId = @UserId;
        DELETE FROM StoryViews WHERE StoryId IN (SELECT StoryId FROM Stories WHERE UserId = @UserId);
        DELETE FROM Stories WHERE UserId = @UserId;
        DELETE FROM StoryViews WHERE UserId = @UserId;
        DELETE FROM VideoLikes WHERE VideoId IN (SELECT VideoId FROM Videos WHERE UserId = @UserId);
        DELETE FROM VideoComments WHERE VideoId IN (SELECT VideoId FROM Videos WHERE UserId = @UserId);
        DELETE FROM VideoLikes WHERE UserId = @UserId;
        DELETE FROM VideoComments WHERE UserId = @UserId;
        DELETE FROM Videos WHERE UserId = @UserId;
        DELETE FROM Messages WHERE SenderId = @UserId;
        DELETE FROM ConversationParticipants WHERE UserId = @UserId;
        DELETE FROM Friendships WHERE RequesterId = @UserId OR AddresseeId = @UserId;
        DELETE FROM Followers WHERE FollowerId = @UserId OR FollowingId = @UserId;
        DELETE FROM Notifications WHERE UserId = @UserId OR ActorId = @UserId;
        DELETE FROM Transactions WHERE WalletId IN (SELECT WalletId FROM Wallets WHERE UserId = @UserId);
        DELETE FROM Wallets WHERE UserId = @UserId;
        DELETE FROM Users WHERE UserId = @UserId;
        
        COMMIT TRANSACTION;
        SELECT 1 AS Success, 'User deleted successfully' AS Message;
    END TRY
    BEGIN CATCH
        ROLLBACK TRANSACTION;
        SELECT 0 AS Success, ERROR_MESSAGE() AS Message;
    END CATCH
END
GO

-- Procedure: Cleanup tất cả user không hoạt động
IF OBJECT_ID('sp_CleanupInactiveUsers', 'P') IS NOT NULL DROP PROCEDURE sp_CleanupInactiveUsers;
GO
CREATE PROCEDURE sp_CleanupInactiveUsers
    @DaysInactive INT = 30,
    @DryRun BIT = 1
AS
BEGIN
    SET NOCOUNT ON;
    
    CREATE TABLE #UsersToDelete (UserId INT, Email NVARCHAR(255), FullName NVARCHAR(100), DaysInactive INT);
    
    INSERT INTO #UsersToDelete (UserId, Email, FullName, DaysInactive)
    SELECT u.UserId, u.Email, u.FullName, DATEDIFF(DAY, u.LastActivityAt, GETDATE())
    FROM Users u
    WHERE u.IsActive = 1
        AND DATEDIFF(DAY, COALESCE(u.LastActivityAt, u.LastSeen, u.CreatedAt), GETDATE()) >= @DaysInactive
        AND NOT EXISTS (SELECT 1 FROM Posts WHERE UserId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
        AND NOT EXISTS (SELECT 1 FROM Comments WHERE UserId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
        AND NOT EXISTS (SELECT 1 FROM Reactions WHERE UserId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()))
        AND NOT EXISTS (SELECT 1 FROM Messages WHERE SenderId = u.UserId AND CreatedAt > DATEADD(DAY, -@DaysInactive, GETDATE()));
    
    SELECT * FROM #UsersToDelete ORDER BY DaysInactive DESC;
    
    IF @DryRun = 0
    BEGIN
        DECLARE @CurrentUserId INT;
        DECLARE user_cursor CURSOR FOR SELECT UserId FROM #UsersToDelete;
        OPEN user_cursor;
        FETCH NEXT FROM user_cursor INTO @CurrentUserId;
        WHILE @@FETCH_STATUS = 0
        BEGIN
            EXEC sp_DeleteUserCompletely @CurrentUserId;
            FETCH NEXT FROM user_cursor INTO @CurrentUserId;
        END
        CLOSE user_cursor;
        DEALLOCATE user_cursor;
        SELECT 'Deleted inactive users' AS Result;
    END
    ELSE
        SELECT 'DRY RUN - No users deleted. Set @DryRun = 0 to delete.' AS Result;
    
    DROP TABLE #UsersToDelete;
END
GO

-- =====================================================
-- TRIGGERS
-- =====================================================

-- Trigger: Cập nhật UpdatedAt cho Users
IF OBJECT_ID('tr_Users_UpdatedAt', 'TR') IS NOT NULL DROP TRIGGER tr_Users_UpdatedAt;
GO
CREATE TRIGGER tr_Users_UpdatedAt ON Users
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Users SET UpdatedAt = GETDATE() 
    WHERE UserId IN (SELECT UserId FROM inserted);
END
GO

-- Trigger: Cập nhật số lượng reaction cho Post
IF OBJECT_ID('tr_Reactions_UpdatePostCount', 'TR') IS NOT NULL DROP TRIGGER tr_Reactions_UpdatePostCount;
GO
CREATE TRIGGER tr_Reactions_UpdatePostCount ON Reactions
AFTER INSERT, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Posts SET ViewCount = ViewCount 
    WHERE PostId IN (SELECT PostId FROM inserted WHERE PostId IS NOT NULL);
END
GO

-- Trigger: Cập nhật số reply cho Comment
IF OBJECT_ID('tr_Comments_UpdateReplyCount', 'TR') IS NOT NULL DROP TRIGGER tr_Comments_UpdateReplyCount;
GO
CREATE TRIGGER tr_Comments_UpdateReplyCount ON Comments
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Comments SET ReplyCount = ReplyCount + 1
    WHERE CommentId IN (SELECT ParentCommentId FROM inserted WHERE ParentCommentId IS NOT NULL);
END
GO

-- Trigger: Cập nhật LastMessageAt cho Conversation
IF OBJECT_ID('tr_Messages_UpdateConversation', 'TR') IS NOT NULL DROP TRIGGER tr_Messages_UpdateConversation;
GO
CREATE TRIGGER tr_Messages_UpdateConversation ON Messages
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Conversations 
    SET LastMessageId = i.MessageId, LastMessageAt = i.CreatedAt, UpdatedAt = GETDATE()
    FROM Conversations c
    INNER JOIN inserted i ON c.ConversationId = i.ConversationId;
END
GO

-- Trigger: Cập nhật UsageCount cho Hashtag
IF OBJECT_ID('tr_PostHashtags_UpdateCount', 'TR') IS NOT NULL DROP TRIGGER tr_PostHashtags_UpdateCount;
GO
CREATE TRIGGER tr_PostHashtags_UpdateCount ON PostHashtags
AFTER INSERT, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Hashtags SET UsageCount = (
        SELECT COUNT(*) FROM PostHashtags WHERE HashtagId = Hashtags.HashtagId
    )
    WHERE HashtagId IN (SELECT HashtagId FROM inserted UNION SELECT HashtagId FROM deleted);
END
GO

-- =====================================================
-- VIEWS FOR COMMON QUERIES
-- =====================================================

-- View: Thông tin người dùng đầy đủ
IF OBJECT_ID('vw_UserProfile', 'V') IS NOT NULL DROP VIEW vw_UserProfile;
GO
CREATE VIEW vw_UserProfile AS
SELECT 
    u.UserId, u.Email, u.FullName, u.Username, u.Avatar, u.CoverImage,
    u.Bio, u.Location, u.Website, u.DateOfBirth, u.Gender,
    u.Workplace, u.Education,
    u.IsVerified, u.IsOnline, u.IsPrivate, u.LastSeen, u.CreatedAt,
    (SELECT COUNT(*) FROM Posts WHERE UserId = u.UserId AND IsDeleted = 0) as PostCount,
    (SELECT COUNT(*) FROM Friendships WHERE Status = 'accepted' AND (RequesterId = u.UserId OR AddresseeId = u.UserId)) as FriendCount,
    (SELECT COUNT(*) FROM Followers WHERE FollowingId = u.UserId) as FollowerCount,
    (SELECT COUNT(*) FROM Followers WHERE FollowerId = u.UserId) as FollowingCount
FROM Users u
WHERE u.IsActive = 1;
GO

-- View: Bài viết với thông tin đầy đủ
IF OBJECT_ID('vw_PostDetails', 'V') IS NOT NULL DROP VIEW vw_PostDetails;
GO
CREATE VIEW vw_PostDetails AS
SELECT 
    p.PostId, p.UserId, p.Content, p.Privacy, p.Location, p.Feeling,
    p.ShareCount, p.ViewCount, p.IsEdited, p.IsPinned, p.CreatedAt, p.UpdatedAt,
    u.FullName, u.Username, u.Avatar, u.IsVerified,
    (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
    (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount
FROM Posts p
INNER JOIN Users u ON p.UserId = u.UserId
WHERE p.IsDeleted = 0;
GO

-- View: Cuộc trò chuyện với tin nhắn cuối
IF OBJECT_ID('vw_ConversationList', 'V') IS NOT NULL DROP VIEW vw_ConversationList;
GO
CREATE VIEW vw_ConversationList AS
SELECT 
    c.ConversationId, c.ConversationType, c.GroupName, c.GroupAvatar,
    c.LastMessageAt, c.CreatedAt,
    m.Content as LastMessageContent, m.MessageType as LastMessageType,
    u.FullName as LastMessageSender
FROM Conversations c
LEFT JOIN Messages m ON c.LastMessageId = m.MessageId
LEFT JOIN Users u ON m.SenderId = u.UserId;
GO

-- =====================================================
-- DEFAULT DATA
-- =====================================================

-- System Settings
IF NOT EXISTS (SELECT 1 FROM SystemSettings WHERE SettingKey = 'app_name')
BEGIN
    INSERT INTO SystemSettings (SettingKey, SettingValue, Description) VALUES
    ('app_name', 'Galaxy Chicken', N'Tên ứng dụng'),
    ('app_version', '3.0.0', N'Phiên bản ứng dụng'),
    ('max_post_length', '5000', N'Độ dài tối đa bài viết'),
    ('max_comment_length', '2000', N'Độ dài tối đa bình luận'),
    ('max_file_size', '52428800', N'Kích thước file tối đa (50MB)'),
    ('story_duration_hours', '24', N'Thời gian hiển thị story (giờ)'),
    ('allowed_image_types', 'jpg,jpeg,png,gif,webp', N'Định dạng ảnh cho phép'),
    ('allowed_video_types', 'mp4,webm,mov', N'Định dạng video cho phép'),
    ('maintenance_mode', '0', N'Chế độ bảo trì'),
    ('banned_words', '[]', N'Danh sách từ khóa cấm trong bài viết và bình luận');
END
GO

-- Premium Plans
IF NOT EXISTS (SELECT 1 FROM PremiumPlans WHERE Name = N'Premium Tháng')
BEGIN
    INSERT INTO PremiumPlans (Name, Description, Price, Duration, Features) VALUES
    (N'Premium Tháng', N'Gói premium 30 ngày với đầy đủ tính năng', 99000, 30, '["premium_badge","no_ads","priority_support","exclusive_stickers"]'),
    (N'Premium Năm', N'Gói premium 365 ngày - Tiết kiệm 20%', 950000, 365, '["premium_badge","no_ads","priority_support","exclusive_stickers","creator_tools"]');
END
GO

-- Gift Items
IF NOT EXISTS (SELECT 1 FROM GiftItems WHERE Name = N'Tim')
BEGIN
    INSERT INTO GiftItems (Name, Icon, Price, Category, SortOrder) VALUES
    (N'Tim', N'❤️', 10, 'basic', 1),
    (N'Hoa hồng', N'🌹', 50, 'basic', 2),
    (N'Ngôi sao', N'⭐', 100, 'basic', 3),
    (N'Kim cương', N'💎', 500, 'premium', 4),
    (N'Vương miện', N'👑', 1000, 'premium', 5),
    (N'Siêu xe', N'🏎️', 5000, 'special', 6),
    (N'Du thuyền', N'🛥️', 10000, 'special', 7);
END
GO

-- =====================================================
IF OBJECT_ID('dbo.ApiRateLimits', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ApiRateLimits (
        RateKey NVARCHAR(255) NOT NULL PRIMARY KEY,
        RequestCount INT NOT NULL,
        ResetAt DATETIME2(3) NOT NULL,
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_ApiRateLimits_ResetAt ON dbo.ApiRateLimits(ResetAt);
END
GO

IF OBJECT_ID('dbo.IdempotencyKeys', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.IdempotencyKeys (
        IdempotencyId BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId INT NOT NULL,
        Scope NVARCHAR(100) NOT NULL,
        IdempotencyKey NVARCHAR(128) NOT NULL,
        RequestHash CHAR(64) NOT NULL,
        Status NVARCHAR(20) NOT NULL DEFAULT 'processing',
        ResponseStatus INT NULL,
        ResponseBody NVARCHAR(MAX) NULL,
        ExpiresAt DATETIME2(3) NOT NULL,
        CreatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_IdempotencyKeys_Users
          FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
        CONSTRAINT UQ_IdempotencyKeys_UserScopeKey
          UNIQUE (UserId, Scope, IdempotencyKey),
        CONSTRAINT CK_IdempotencyKeys_Status
          CHECK (Status IN ('processing', 'completed'))
    );
    CREATE INDEX IX_IdempotencyKeys_ExpiresAt ON dbo.IdempotencyKeys(ExpiresAt);
END
GO

-- END OF COMPLETE SCHEMA
-- =====================================================

PRINT N'✅ Galaxy Chicken Complete Database Schema v3.0 created successfully!';
PRINT N'ℹ️ Chạy npm run db:create-admin để tạo tài khoản quản trị đầu tiên.';
GO
