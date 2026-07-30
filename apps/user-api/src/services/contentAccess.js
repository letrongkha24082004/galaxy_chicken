const { sql } = require('../config/database')

const blockPredicate = (ownerExpression, viewerParameter = 'viewerId') => `
  NOT EXISTS (
    SELECT 1
    FROM BlockedUsers blocked
    WHERE
      (blocked.UserId = @${viewerParameter} AND blocked.BlockedUserId = ${ownerExpression})
      OR
      (blocked.UserId = ${ownerExpression} AND blocked.BlockedUserId = @${viewerParameter})
  )
`

const friendshipPredicate = (ownerExpression, viewerParameter = 'viewerId') => `
  EXISTS (
    SELECT 1
    FROM Friendships friendship
    WHERE friendship.Status = 'accepted'
      AND (
        (friendship.RequesterId = @${viewerParameter} AND friendship.AddresseeId = ${ownerExpression})
        OR
        (friendship.RequesterId = ${ownerExpression} AND friendship.AddresseeId = @${viewerParameter})
      )
  )
`

const postAccessPredicate = (postAlias = 'p', viewerParameter = 'viewerId') => `
  ${postAlias}.IsDeleted = 0
  AND ${blockPredicate(`${postAlias}.UserId`, viewerParameter)}
  AND (
    ${postAlias}.UserId = @${viewerParameter}
    OR ${postAlias}.Privacy = 'public'
    OR (
      ${postAlias}.Privacy = 'friends'
      AND ${friendshipPredicate(`${postAlias}.UserId`, viewerParameter)}
    )
  )
`

const storyAccessPredicate = (storyAlias = 's', viewerParameter = 'viewerId') => `
  ${storyAlias}.IsDeleted = 0
  AND ${storyAlias}.ExpiresAt > GETDATE()
  AND ${blockPredicate(`${storyAlias}.UserId`, viewerParameter)}
  AND (
    ${storyAlias}.UserId = @${viewerParameter}
    OR ${storyAlias}.Privacy = 'public'
    OR (
      ${storyAlias}.Privacy = 'friends'
      AND ${friendshipPredicate(`${storyAlias}.UserId`, viewerParameter)}
    )
    OR (
      ${storyAlias}.Privacy = 'close_friends'
      AND EXISTS (
        SELECT 1
        FROM CloseFriends closeFriend
        WHERE closeFriend.UserId = ${storyAlias}.UserId
          AND closeFriend.FriendId = @${viewerParameter}
      )
    )
  )
`

const getAccessiblePost = async (connection, postId, viewerId) => {
  const result = await connection.request()
    .input('postId', sql.Int, postId)
    .input('viewerId', sql.Int, viewerId)
    .query(`
      SELECT p.PostId, p.UserId, p.Content, p.Privacy, p.CreatedAt, p.UpdatedAt,
             p.OriginalPostId, p.ShareCount
      FROM Posts p
      WHERE p.PostId = @postId
        AND ${postAccessPredicate('p')}
    `)
  return result.recordset[0] || null
}

const getAccessibleStory = async (connection, storyId, viewerId) => {
  const result = await connection.request()
    .input('storyId', sql.Int, storyId)
    .input('viewerId', sql.Int, viewerId)
    .query(`
      SELECT s.StoryId, s.UserId, s.MediaUrl, s.MediaType, s.Caption, s.Privacy,
             s.CreatedAt, s.ExpiresAt
      FROM Stories s
      WHERE s.StoryId = @storyId
        AND ${storyAccessPredicate('s')}
    `)
  return result.recordset[0] || null
}

module.exports = {
  blockPredicate,
  friendshipPredicate,
  getAccessiblePost,
  getAccessibleStory,
  postAccessPredicate,
  storyAccessPredicate
}
