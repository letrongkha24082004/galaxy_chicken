USE GalaxyChicken;
GO

SET XACT_ABORT ON;
GO

-- The runtime upload pipeline has a deliberate 50 MiB hard ceiling. Keep the
-- administrator-visible setting within that supported limit.
UPDATE dbo.SystemSettings
SET SettingValue = '52428800',
    UpdatedAt = GETDATE()
WHERE SettingKey = 'max_file_size'
  AND (
    TRY_CONVERT(BIGINT, SettingValue) IS NULL
    OR TRY_CONVERT(BIGINT, SettingValue) > 52428800
  );
GO

IF NOT EXISTS (
    SELECT 1 FROM dbo.SystemSettings WHERE SettingKey = 'banned_words'
)
BEGIN
    INSERT INTO dbo.SystemSettings (SettingKey, SettingValue, Description)
    VALUES ('banned_words', '[]', N'Danh sách từ khóa cấm trong bài viết và bình luận');
END;
GO
