SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRANSACTION;

UPDATE Users
SET Avatar = SUBSTRING(Avatar, LEN('/uploads/images/') + 1, 500)
WHERE Avatar LIKE '/uploads/images/%';

UPDATE Users
SET CoverImage = SUBSTRING(CoverImage, LEN('/uploads/images/') + 1, 500)
WHERE CoverImage LIKE '/uploads/images/%';

COMMIT TRANSACTION;
