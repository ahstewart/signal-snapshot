type	name	tbl_name	sql
index	attachment_backup_jobs_receivedAt	attachment_backup_jobs	CREATE INDEX attachment_backup_jobs_receivedAt
      ON attachment_backup_jobs (
        receivedAt
    )
index	attachment_backup_jobs_type_receivedAt	attachment_backup_jobs	CREATE INDEX attachment_backup_jobs_type_receivedAt
      ON attachment_backup_jobs (
        type, receivedAt
    )
index	attachment_downloads_active_messageId	attachment_downloads	CREATE INDEX attachment_downloads_active_messageId
      ON attachment_downloads (
        active, messageId
    )
index	attachment_downloads_active_receivedAt	attachment_downloads	CREATE INDEX attachment_downloads_active_receivedAt
      ON attachment_downloads (
        active, receivedAt
    )
index	attachment_downloads_active_source_receivedAt	attachment_downloads	CREATE INDEX attachment_downloads_active_source_receivedAt
        ON attachment_downloads (
            active, source, receivedAt
        )
index	attachment_downloads_messageId	attachment_downloads	CREATE INDEX attachment_downloads_messageId
      ON attachment_downloads (
        messageId
    )
index	attachment_downloads_source_ciphertextSize	attachment_downloads	CREATE INDEX attachment_downloads_source_ciphertextSize
        ON attachment_downloads (
            source, ciphertextSize
        )
index	attachments_protected_from_deletion_reuseToken	attachments_protected_from_deletion	CREATE INDEX attachments_protected_from_deletion_reuseToken
      ON attachments_protected_from_deletion (reuseToken)
index	callLinks_adminKey	callLinks	CREATE INDEX callLinks_adminKey
      ON callLinks (adminKey)
index	callLinks_deleted	callLinks	CREATE INDEX callLinks_deleted
      ON callLinks (deleted, roomId)
index	callLinks_expiring	callLinks	CREATE INDEX callLinks_expiring ON callLinks(deletedAt)
index	callsHistory_byConversation_order	callsHistory	CREATE INDEX callsHistory_byConversation_order ON callsHistory (peerId, timestamp DESC, callId)
index	callsHistory_callAndGroupInfo_optimize	callsHistory	CREATE INDEX callsHistory_callAndGroupInfo_optimize on callsHistory (
      direction,
      peerId,
      timestamp DESC,
      status
    )
index	callsHistory_incoming_missed	callsHistory	CREATE INDEX callsHistory_incoming_missed
      ON callsHistory (callId, status, direction)
      WHERE status IS 'Missed'
        AND direction IS 'Incoming'
index	callsHistory_order	callsHistory	CREATE INDEX callsHistory_order ON callsHistory
      (timestamp DESC, callId, peerId)
index	chatFolders_by_position	chatFolders	CREATE INDEX chatFolders_by_position on chatFolders (position)
index	conversations_active	conversations	CREATE INDEX conversations_active ON conversations (
      active_at
    ) WHERE active_at IS NOT NULL
index	conversations_customChatColorId	conversations	CREATE INDEX conversations_customChatColorId
      ON conversations (customChatColorId)
index	conversations_e164	conversations	CREATE INDEX conversations_e164 ON conversations(e164)
index	conversations_groupId	conversations	CREATE INDEX conversations_groupId ON conversations(groupId)
index	conversations_serviceId	conversations	CREATE INDEX conversations_serviceId ON conversations(serviceId)
index	conversations_type	conversations	CREATE INDEX conversations_type ON conversations (
      type
    ) WHERE type IS NOT NULL
index	defunctCallLinks_expiring	defunctCallLinks	CREATE INDEX defunctCallLinks_expiring ON defunctCallLinks(addedAt)
index	donationReceipts_byTimestamp	donationReceipts	CREATE INDEX donationReceipts_byTimestamp on donationReceipts(timestamp)
index	edited_messages_messageId	edited_messages	CREATE INDEX edited_messages_messageId
      ON edited_messages(messageId)
index	edited_messages_sent_at	edited_messages	CREATE INDEX edited_messages_sent_at ON edited_messages (sentAt)
index	edited_messages_unread	edited_messages	CREATE INDEX edited_messages_unread ON edited_messages (readStatus, conversationId)
index	expiring_message_by_conversation_and_received_at	messages	CREATE INDEX expiring_message_by_conversation_and_received_at
      ON messages
      (
        conversationId,
        storyId,
        expirationStartTimestamp,
        expireTimer,
        received_at
      )
      WHERE isStory IS 0 AND type IS 'incoming'
index	favorite_stickers_by_favoritedAtTimestampMs	favorite_stickers	CREATE INDEX favorite_stickers_by_favoritedAtTimestampMs on favorite_stickers (favoritedAtTimestampMs)
index	jobs_timestamp	jobs	CREATE INDEX jobs_timestamp ON jobs (timestamp)
index	kyberPreKeys_ourServiceId	kyberPreKeys	CREATE INDEX kyberPreKeys_ourServiceId ON kyberPreKeys (ourServiceId)
index	mentions_aci	mentions	CREATE INDEX mentions_aci ON mentions (mentionAci)
index	mentions_messageId	mentions	CREATE INDEX mentions_messageId
      ON mentions(messageId)
index	message_attachments_backupThumbnailPath	message_attachments	CREATE INDEX message_attachments_backupThumbnailPath ON message_attachments (backupThumbnailPath)
index	message_attachments_getOlderMedia	message_attachments	CREATE INDEX message_attachments_getOlderMedia ON message_attachments
    (conversationId, attachmentType, receivedAt DESC, sentAt DESC)
    WHERE
      editHistoryIndex IS -1 AND
      messageType IN ('incoming', 'outgoing') AND
      isViewOnce IS NOT 1
  
index	message_attachments_path	message_attachments	CREATE INDEX message_attachments_path ON message_attachments (path)
index	message_attachments_plaintextHash	message_attachments	CREATE INDEX message_attachments_plaintextHash ON message_attachments (plaintextHash)
index	message_attachments_screenshotPath	message_attachments	CREATE INDEX message_attachments_screenshotPath ON message_attachments (screenshotPath)
index	message_attachments_sortBiggerMedia	message_attachments	CREATE INDEX message_attachments_sortBiggerMedia ON message_attachments
    (conversationId, attachmentType, size DESC, receivedAt DESC, sentAt DESC)
    WHERE
      editHistoryIndex IS -1 AND
      messageType IN ('incoming', 'outgoing') AND
      isViewOnce IS NOT 1
index	message_attachments_thumbnailPath	message_attachments	CREATE INDEX message_attachments_thumbnailPath ON message_attachments (thumbnailPath)
index	message_user_initiated	messages	CREATE INDEX message_user_initiated ON messages (conversationId, isUserInitiatedMessage)
index	messages_activity	messages	CREATE INDEX messages_activity ON messages
      (conversationId, shouldAffectActivity, isTimerChangeFromSync,
       isGroupLeaveEventFromOther, received_at, sent_at)
index	messages_by_date_addressable	messages	CREATE INDEX messages_by_date_addressable
      ON messages (
        conversationId, isAddressableMessage, received_at, sent_at
    )
index	messages_by_date_addressable_nondisappearing	messages	CREATE INDEX messages_by_date_addressable_nondisappearing
      ON messages (
        conversationId, isAddressableMessage, received_at, sent_at
    ) WHERE expireTimer IS NULL
index	messages_by_distribution_list	messages	CREATE INDEX messages_by_distribution_list
      ON messages(storyDistributionListId, received_at)
      WHERE storyDistributionListId IS NOT NULL
index	messages_by_storyId	messages	CREATE INDEX messages_by_storyId ON messages (storyId)
index	messages_call	messages	CREATE INDEX messages_call ON messages
      (type, conversationId, callId, sent_at)
      WHERE type IS 'call-history'
index	messages_callHistory_markReadBefore	messages	CREATE INDEX messages_callHistory_markReadBefore
      ON messages (type, seenStatus, received_at DESC)
      WHERE type IS 'call-history'
index	messages_callHistory_markReadByConversationBefore	messages	CREATE INDEX messages_callHistory_markReadByConversationBefore
      ON messages (type, conversationId, seenStatus, sent_at DESC)
      WHERE type IS 'call-history'
index	messages_callHistory_seenStatus	messages	CREATE INDEX messages_callHistory_seenStatus
      ON messages (type, seenStatus)
      WHERE type IS 'call-history'
index	messages_conversation	messages	CREATE INDEX messages_conversation ON messages
      (conversationId, isStory, storyId, received_at, sent_at)
index	messages_conversationId_expirationStartTimestamp	messages	CREATE INDEX messages_conversationId_expirationStartTimestamp
    ON messages (conversationId, expirationStartTimestamp)
    WHERE hasExpireTimer IS 1
index	messages_conversation_no_story_id	messages	CREATE INDEX messages_conversation_no_story_id ON messages
      (conversationId, isStory, received_at, sent_at)
index	messages_expires_at	messages	CREATE INDEX messages_expires_at ON messages (
      expiresAt
    )
index	messages_hasAttachments	messages	CREATE INDEX messages_hasAttachments
      ON messages (conversationId, hasAttachments, received_at)
      WHERE type IS NOT 'story' AND storyId IS NULL
index	messages_hasContacts	messages	CREATE INDEX messages_hasContacts
      ON messages (conversationId, received_at DESC, sent_at DESC)
      WHERE
        hasContacts IS 1 AND
        isViewOnce IS NOT 1 AND
        type IN ('incoming', 'outgoing')
index	messages_hasFileAttachments	messages	CREATE INDEX messages_hasFileAttachments
      ON messages (conversationId, hasFileAttachments, received_at)
      WHERE type IS NOT 'story' AND storyId IS NULL
index	messages_hasPreviews	messages	CREATE INDEX messages_hasPreviews
      ON messages (conversationId, received_at DESC, sent_at DESC)
      WHERE
        hasPreviews IS 1 AND
        isViewOnce IS NOT 1 AND
        type IN ('incoming', 'outgoing')
index	messages_hasVisualMediaAttachments	messages	CREATE INDEX messages_hasVisualMediaAttachments
      ON messages (
        conversationId, isStory, storyId,
        hasVisualMediaAttachments, received_at, sent_at
      )
      WHERE hasVisualMediaAttachments IS 1
index	messages_id	messages	CREATE INDEX messages_id ON messages (id ASC)
index	messages_isStory	messages	CREATE INDEX messages_isStory
      ON messages(received_at, sent_at)
      WHERE isStory = 1
index	messages_preview	messages	CREATE INDEX messages_preview ON messages
      (conversationId, shouldAffectPreview, isGroupLeaveEventFromOther,
       received_at, sent_at)
index	messages_preview_without_story	messages	CREATE INDEX messages_preview_without_story ON messages
      (conversationId, shouldAffectPreview, isGroupLeaveEventFromOther,
       received_at, sent_at) WHERE storyId IS NULL
index	messages_receipt	messages	CREATE INDEX messages_receipt ON messages (sent_at)
index	messages_schemaVersion	messages	CREATE INDEX messages_schemaVersion ON messages (schemaVersion)
index	messages_searchOrder	messages	CREATE INDEX messages_searchOrder on messages(received_at, sent_at)
index	messages_sourceServiceId	messages	CREATE INDEX messages_sourceServiceId on messages(sourceServiceId)
index	messages_story_replies	messages	CREATE INDEX messages_story_replies
      ON messages (storyId, received_at, sent_at)
      WHERE isStory IS 0
index	messages_unexpectedly_missing_expiration_start_timestamp	messages	CREATE INDEX messages_unexpectedly_missing_expiration_start_timestamp ON messages (
      expireTimer, expirationStartTimestamp, type
    )
    WHERE expireTimer IS NOT NULL AND expirationStartTimestamp IS NULL
index	messages_unread	messages	CREATE INDEX messages_unread ON messages
      (conversationId, readStatus, isStory, storyId, received_at, sent_at) WHERE readStatus IS NOT NULL
index	messages_unread_mentions	messages	CREATE INDEX messages_unread_mentions ON messages
      (conversationId, readStatus, mentionsMe, isStory, storyId, received_at, sent_at)
      WHERE readStatus IS NOT NULL
index	messages_unread_mentions_no_story_id	messages	CREATE INDEX messages_unread_mentions_no_story_id ON messages
      (conversationId, readStatus, mentionsMe, isStory, received_at, sent_at)
      WHERE isStory IS 0 AND readStatus IS NOT NULL
index	messages_unread_no_story_id	messages	CREATE INDEX messages_unread_no_story_id ON messages
      (conversationId, readStatus, isStory, received_at, sent_at)
      WHERE readStatus IS NOT NULL
index	messages_unread_poll_votes	messages	CREATE INDEX messages_unread_poll_votes ON messages (
      conversationId,
      received_at
    ) WHERE hasUnreadPollVotes = 1 AND type IS 'outgoing'
index	messages_unseen_no_story	messages	CREATE INDEX messages_unseen_no_story ON messages
      (conversationId, seenStatus, isStory, received_at, sent_at)
      WHERE
        seenStatus IS NOT NULL
index	messages_unseen_with_story	messages	CREATE INDEX messages_unseen_with_story ON messages
      (conversationId, seenStatus, isStory, storyId, received_at, sent_at)
      WHERE
        seenStatus IS NOT NULL
index	messages_view_once	messages	CREATE INDEX messages_view_once ON messages
      (isErased) WHERE isViewOnce = 1
index	pinnedMessages_byConversation	pinnedMessages	CREATE INDEX pinnedMessages_byConversation
      ON pinnedMessages(
        conversationId,
        pinnedAt DESC,
        messageId
      )
index	pinnedMessages_byExpiresAt	pinnedMessages	CREATE INDEX pinnedMessages_byExpiresAt
      ON pinnedMessages(
        expiresAt ASC
      )
      WHERE expiresAt IS NOT NULL
index	preKeys_ourServiceId	preKeys	CREATE INDEX preKeys_ourServiceId ON preKeys (ourServiceId)
index	reaction_identifier	reactions	CREATE INDEX reaction_identifier ON reactions (
      emoji,
      targetAuthorAci,
      targetTimestamp
    )
index	reactions_byTimestamp	reactions	CREATE INDEX reactions_byTimestamp
    ON reactions
    (fromId, timestamp)
index	reactions_messageId	reactions	CREATE INDEX reactions_messageId
      ON reactions (messageId)
index	reactions_unread	reactions	CREATE INDEX reactions_unread ON reactions (
      conversationId,
      unread
    )
index	recentEmojis_order	recentEmojis	CREATE INDEX recentEmojis_order ON recentEmojis (lastUsedAt DESC)
index	recentGifs_order	recentGifs	CREATE INDEX recentGifs_order ON recentGifs (
      lastUsedAt DESC
    )
index	sendLogMessageIdsByMessage	sendLogMessageIds	CREATE INDEX sendLogMessageIdsByMessage
      ON sendLogMessageIds (messageId)
index	sendLogPayloadsByTimestamp	sendLogPayloads	CREATE INDEX sendLogPayloadsByTimestamp ON sendLogPayloads (timestamp)
index	sendLogRecipientsByRecipient	sendLogRecipients	CREATE INDEX sendLogRecipientsByRecipient
      ON sendLogRecipients (recipientServiceId, deviceId)
index	signedPreKeys_ourServiceId	signedPreKeys	CREATE INDEX signedPreKeys_ourServiceId ON signedPreKeys (ourServiceId)
index	sticker_packs_by_position_and_id	sticker_packs	CREATE INDEX sticker_packs_by_position_and_id ON sticker_packs (
      position ASC,
      id ASC
    )
index	stickers_recents	stickers	CREATE INDEX stickers_recents
      ON stickers (
        lastUsed
    ) WHERE lastUsed IS NOT NULL
index	storyReads_data	storyReads	CREATE INDEX storyReads_data ON storyReads (
      storyReadDate, authorId, conversationId
    )
index	storyReads_storyId	storyReads	CREATE INDEX storyReads_storyId
      ON storyReads (storyId)
index	syncTasks_delete	syncTasks	CREATE INDEX syncTasks_delete ON syncTasks (attempts DESC)
index	syncTasks_type	syncTasks	CREATE INDEX syncTasks_type ON syncTasks (type)
index	unprocessed_byReceivedAtCounter	unprocessed	CREATE INDEX unprocessed_byReceivedAtCounter ON unprocessed
      (receivedAtCounter)
index	unprocessed_byReceivedAtDate	unprocessed	CREATE INDEX unprocessed_byReceivedAtDate ON unprocessed
      (receivedAtDate)
index	unresolved_sticker_refs	sticker_references	CREATE INDEX unresolved_sticker_refs
    ON sticker_references (packId, stickerId)
    WHERE isUnresolved IS 1
table	account	account	CREATE TABLE account (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      defaultBubbleColorPreset TEXT,
      defaultCustomChatColorId INTEGER
        REFERENCES customChatColors(id) ON DELETE SET NULL
    ) STRICT
table	attachment_backup_jobs	attachment_backup_jobs	CREATE TABLE attachment_backup_jobs (
      mediaName TEXT NOT NULL PRIMARY KEY,
      type TEXT NOT NULL,
      data TEXT NOT NULL,
      receivedAt INTEGER NOT NULL,

      -- job manager fields
      attempts INTEGER NOT NULL,
      active INTEGER NOT NULL,
      retryAfter INTEGER,
      lastAttemptTimestamp INTEGER
    ) STRICT
table	attachment_downloads	attachment_downloads	CREATE TABLE "attachment_downloads" (
        messageId TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        attachmentType TEXT NOT NULL,
        attachmentSignature TEXT NOT NULL,
        receivedAt INTEGER NOT NULL,
        sentAt INTEGER NOT NULL,
        contentType TEXT NOT NULL,
        size INTEGER NOT NULL,
        attachmentJson TEXT NOT NULL,
        active INTEGER NOT NULL,
        attempts INTEGER NOT NULL,
        retryAfter INTEGER,
        lastAttemptTimestamp INTEGER, source TEXT NOT NULL DEFAULT standard, ciphertextSize INTEGER NOT NULL DEFAULT 0, originalSource TEXT NOT NULL DEFAULT standard,

        PRIMARY KEY (messageId, attachmentType, attachmentSignature)
      ) STRICT
table	attachment_downloads_backup_stats	attachment_downloads_backup_stats	CREATE TABLE attachment_downloads_backup_stats (
      id INTEGER PRIMARY KEY CHECK (id = 0),
      totalBytes INTEGER NOT NULL,
      completedBytes INTEGER NOT NULL
    ) STRICT
table	attachments_protected_from_deletion	attachments_protected_from_deletion	CREATE TABLE attachments_protected_from_deletion (
      path TEXT NOT NULL,
      reuseToken TEXT NOT NULL,
      PRIMARY KEY (path, reuseToken)
    ) STRICT
table	backup_cdn_object_metadata	backup_cdn_object_metadata	CREATE TABLE backup_cdn_object_metadata (
      mediaId TEXT NOT NULL PRIMARY KEY,
      cdnNumber INTEGER NOT NULL,
      sizeOnBackupCdn INTEGER
    ) STRICT
table	badgeImageFiles	badgeImageFiles	CREATE TABLE badgeImageFiles(
      badgeId TEXT REFERENCES badges(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
      'order' INTEGER NOT NULL,
      url TEXT NOT NULL,
      localPath TEXT,
      theme TEXT NOT NULL
    )
table	badges	badges	CREATE TABLE badges(
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      descriptionTemplate TEXT NOT NULL
    )
table	callLinks	callLinks	CREATE TABLE callLinks (
      roomId TEXT NOT NULL PRIMARY KEY,
      rootKey BLOB NOT NULL,
      adminKey BLOB,
      name TEXT NOT NULL,
      -- Enum which stores CallLinkRestrictions from ringrtc
      restrictions INTEGER NOT NULL,
      revoked INTEGER NOT NULL,
      expiration INTEGER
    , deleted INTEGER NOT NULL DEFAULT 0, storageID TEXT, storageVersion INTEGER, storageUnknownFields BLOB, storageNeedsSync INTEGER NOT NULL DEFAULT 0, deletedAt INTEGER) STRICT
table	callsHistory	callsHistory	CREATE TABLE callsHistory (
      callId TEXT PRIMARY KEY,
      peerId TEXT NOT NULL, -- conversation id (legacy) | uuid | groupId | roomId
      ringerId TEXT DEFAULT NULL, -- ringer uuid
      mode TEXT NOT NULL, -- enum "Direct" | "Group"
      type TEXT NOT NULL, -- enum "Audio" | "Video" | "Group"
      direction TEXT NOT NULL, -- enum "Incoming" | "Outgoing
      -- Direct: enum "Pending" | "Missed" | "Accepted" | "Deleted"
      -- Group: enum "GenericGroupCall" | "OutgoingRing" | "Ringing" | "Joined" | "Missed" | "Declined" | "Accepted" | "Deleted"
      status TEXT NOT NULL,
      timestamp INTEGER NOT NULL, startedById TEXT DEFAULT NULL, endedTimestamp INTEGER DEFAULT NULL,
      UNIQUE (callId, peerId) ON CONFLICT FAIL
    )
table	chatFolders	chatFolders	CREATE TABLE chatFolders (
      id TEXT NOT NULL PRIMARY KEY,
      folderType INTEGER NOT NULL,
      name TEXT NOT NULL,
      position INTEGER NOT NULL,
      showOnlyUnread INTEGER NOT NULL,
      showMutedChats INTEGER NOT NULL,
      includeAllIndividualChats INTEGER NOT NULL,
      includeAllGroupChats INTEGER NOT NULL,
      includedConversationIds TEXT NOT NULL,
      excludedConversationIds TEXT NOT NULL,
      deletedAtTimestampMs INTEGER NOT NULL,
      storageID TEXT,
      storageVersion INTEGER,
      storageUnknownFields BLOB,
      storageNeedsSync INTEGER NOT NULL
    ) STRICT
table	conversations	conversations	CREATE TABLE conversations(
      id STRING PRIMARY KEY ASC,
      json TEXT,

      active_at INTEGER,
      type STRING,
      members TEXT,
      name TEXT,
      profileName TEXT
    , profileFamilyName TEXT, profileFullName TEXT, e164 TEXT, serviceId TEXT, groupId TEXT, profileLastFetchedAt INTEGER, expireTimerVersion INTEGER NOT NULL DEFAULT 1, bubbleColorPreset TEXT, customChatColorId INTEGER
        REFERENCES customChatColors(id) ON DELETE SET NULL)
table	customChatColors	customChatColors	CREATE TABLE customChatColors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solid INTEGER,
      gradientStart INTEGER,
      gradientEnd INTEGER,
      gradientAngle INTEGER
    ) STRICT
table	defunctCallLinks	defunctCallLinks	CREATE TABLE defunctCallLinks (
      roomId TEXT NOT NULL PRIMARY KEY,
      rootKey BLOB NOT NULL,
      adminKey BLOB
    , storageID TEXT, storageVersion INTEGER, storageUnknownFields BLOB, storageNeedsSync INTEGER NOT NULL DEFAULT 0, addedAt INTEGER NOT NULL) STRICT
table	donationReceipts	donationReceipts	CREATE TABLE donationReceipts(
      id TEXT NOT NULL PRIMARY KEY,
      currencyType TEXT NOT NULL,
      paymentAmount INTEGER NOT NULL,
      timestamp INTEGER NOT NULL
    ) STRICT
table	edited_messages	edited_messages	CREATE TABLE edited_messages(
      messageId STRING REFERENCES messages(id)
        ON DELETE CASCADE,
      sentAt INTEGER,
      readStatus INTEGER
    , conversationId STRING)
table	favorite_stickers	favorite_stickers	CREATE TABLE favorite_stickers (
      packId TEXT NOT NULL,
      stickerId INTEGER NOT NULL,
      packKey TEXT,
      favoritedAtTimestampMs INTEGER,
      deletedAtTimestampMs INTEGER,
      status TEXT NOT NULL,
      storageID TEXT,
      storageVersion INTEGER,
      storageUnknownFields BLOB,
      storageNeedsSync INTEGER NOT NULL DEFAULT 0,

      PRIMARY KEY (packId, stickerId)
    ) STRICT
table	groupCallRingCancellations	groupCallRingCancellations	CREATE TABLE groupCallRingCancellations(
      ringId INTEGER PRIMARY KEY,
      createdAt INTEGER NOT NULL
    )
table	groupSendCombinedEndorsement	groupSendCombinedEndorsement	CREATE TABLE groupSendCombinedEndorsement (
      groupId TEXT NOT NULL PRIMARY KEY, -- Only one endorsement per group
      expiration INTEGER NOT NULL, -- Unix timestamp in seconds
      endorsement BLOB NOT NULL
    ) STRICT
table	groupSendMemberEndorsement	groupSendMemberEndorsement	CREATE TABLE groupSendMemberEndorsement (
      groupId TEXT NOT NULL,
      memberAci TEXT NOT NULL,
      expiration INTEGER NOT NULL, -- Unix timestamp in seconds
      endorsement BLOB NOT NULL,
      PRIMARY KEY (groupId, memberAci) -- Only one endorsement per group member
    ) STRICT
table	hidden_sticker_packs	hidden_sticker_packs	CREATE TABLE hidden_sticker_packs (
      packId TEXT NOT NULL,
      packKey TEXT,
      unhiddenAtTimestampMs INTEGER,
      storageID TEXT,
      storageVersion INTEGER,
      storageUnknownFields BLOB,
      storageNeedsSync INTEGER NOT NULL DEFAULT 0,

      PRIMARY KEY (packId)
    ) STRICT
table	identityKeys	identityKeys	CREATE TABLE identityKeys(
      id STRING PRIMARY KEY ASC,
      json TEXT
    )
table	items	items	CREATE TABLE items(
      id STRING PRIMARY KEY ASC,
      json TEXT
    )
table	jobs	jobs	CREATE TABLE jobs(
      id TEXT PRIMARY KEY,
      queueType TEXT STRING NOT NULL,
      timestamp INTEGER NOT NULL,
      data STRING TEXT
    )
table	key_transparency_account_data	key_transparency_account_data	CREATE TABLE key_transparency_account_data (
      aci TEXT NOT NULL PRIMARY KEY,
      data BLOB NOT NULL
    ) STRICT
table	kyberPreKey_triples	kyberPreKey_triples	CREATE TABLE kyberPreKey_triples (
      id TEXT NOT NULL REFERENCES kyberPreKeys(id) ON DELETE CASCADE,
      signedPreKeyId INTEGER NOT NULL,
      baseKey BLOB NOT NULL,
      UNIQUE(id, signedPreKeyId, baseKey) ON CONFLICT FAIL
    ) STRICT
table	kyberPreKeys	kyberPreKeys	CREATE TABLE kyberPreKeys(
      id STRING PRIMARY KEY NOT NULL,
      json TEXT NOT NULL, ourServiceId NUMBER
      GENERATED ALWAYS AS (json_extract(json, '$.ourServiceId')))
table	linkedDevices	linkedDevices	CREATE TABLE linkedDevices (
      id INTEGER PRIMARY KEY NOT NULL,
      
      createdAt INTEGER,
      lastSeenAt INTEGER NOT NULL,
      name TEXT,
      registrationId INTEGER NOT NULL
    ) STRICT
table	megaphones	megaphones	CREATE TABLE megaphones (
      id TEXT NOT NULL PRIMARY KEY,
      desktopMinVersion TEXT,
      priority INTEGER NOT NULL,
      dontShowBeforeEpochMs INTEGER NOT NULL,
      dontShowAfterEpochMs INTEGER NOT NULL,
      showForNumberOfDays INTEGER NOT NULL,
      primaryCtaId TEXT,
      secondaryCtaId TEXT,
      primaryCtaDataJson TEXT,
      secondaryCtaDataJson TEXT,
      conditionalId TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      primaryCtaText TEXT,
      secondaryCtaText TEXT,
      imagePath TEXT,
      localeFetched TEXT NOT NULL,
      shownAt INTEGER,
      snoozedAt INTEGER,
      snoozeCount INTEGER NOT NULL,
      isFinished INTEGER NOT NULL
    ) STRICT
table	mentions	mentions	CREATE TABLE mentions (
      messageId REFERENCES messages(id) ON DELETE CASCADE,
      mentionAci STRING,
      start INTEGER,
      length INTEGER
    )
table	message_attachments	message_attachments	CREATE TABLE message_attachments (
      messageId TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      -- For editHistoryIndex to be part of the primary key, it cannot be NULL in strict tables.
      -- For that reason, we use a value of -1 to indicate that it is the root message (not in editHistory)
      editHistoryIndex INTEGER NOT NULL,
      attachmentType TEXT NOT NULL, -- 'long-message' | 'quote' | 'attachment' | 'preview' | 'contact' | 'sticker'
      orderInMessage INTEGER NOT NULL,
      conversationId TEXT NOT NULL,
      sentAt INTEGER NOT NULL,
      clientUuid TEXT,
      size INTEGER NOT NULL,
      contentType TEXT NOT NULL,
      path TEXT,
      plaintextHash TEXT,
      localKey TEXT,
      caption TEXT,
      fileName TEXT,
      blurHash TEXT,
      height INTEGER,
      width INTEGER,
      digest TEXT,
      key TEXT,
      downloadPath TEXT,
      version INTEGER,
      incrementalMac TEXT,
      incrementalMacChunkSize INTEGER,
      transitCdnKey TEXT,
      transitCdnNumber INTEGER,
      transitCdnUploadTimestamp INTEGER,
      backupCdnNumber INTEGER,
      thumbnailPath TEXT,
      thumbnailSize INTEGER,
      thumbnailContentType TEXT,
      thumbnailLocalKey TEXT,
      thumbnailVersion INTEGER,
      screenshotPath TEXT,
      screenshotSize INTEGER,
      screenshotContentType TEXT,
      screenshotLocalKey TEXT,
      screenshotVersion INTEGER,
      backupThumbnailPath TEXT,
      backupThumbnailSize INTEGER,
      backupThumbnailContentType TEXT,
      backupThumbnailLocalKey TEXT,
      backupThumbnailVersion INTEGER,
      storyTextAttachmentJson TEXT,
      localBackupPath TEXT,
      flags INTEGER,
      error INTEGER,
      wasTooBig INTEGER,
      isCorrupted INTEGER,
      copiedFromQuotedAttachment INTEGER,
      pending INTEGER,
      backfillError INTEGER, messageType TEXT, receivedAt INTEGER, receivedAtMs INTEGER, isViewOnce INTEGER, duration REAL, audioWaveform BLOB, transcodingTargetQuality INTEGER,
      PRIMARY KEY (messageId, editHistoryIndex, attachmentType, orderInMessage)
    ) STRICT
table	messages	messages	CREATE TABLE messages(
      rowid INTEGER PRIMARY KEY ASC,
      id STRING UNIQUE,
      json TEXT,
      readStatus INTEGER,
      expires_at INTEGER,
      sent_at INTEGER,
      schemaVersion INTEGER,
      conversationId STRING,
      received_at INTEGER,
      hasAttachments INTEGER,
      hasFileAttachments INTEGER,
      hasVisualMediaAttachments INTEGER,
      expireTimer INTEGER,
      expirationStartTimestamp INTEGER,
      type STRING,
      body TEXT,
      messageTimer INTEGER,
      messageTimerStart INTEGER,
      messageTimerExpiresAt INTEGER,
      isErased INTEGER,
      isViewOnce INTEGER,
      sourceServiceId TEXT, serverGuid STRING NULL, sourceDevice INTEGER, storyId STRING, isStory INTEGER
      GENERATED ALWAYS AS (type IS 'story'), isChangeCreatedByUs INTEGER NOT NULL DEFAULT 0, isTimerChangeFromSync INTEGER
      GENERATED ALWAYS AS (
        json_extract(json, '$.expirationTimerUpdate.fromSync') IS 1
      ), seenStatus NUMBER default 0, storyDistributionListId STRING, expiresAt INT
      GENERATED ALWAYS
      AS (ifnull(
        expirationStartTimestamp + (expireTimer * 1000),
        9007199254740991
      )), isUserInitiatedMessage INTEGER
      GENERATED ALWAYS AS (
        type IS NULL
        OR
        type NOT IN (
          'change-number-notification',
          'contact-removed-notification',
          'conversation-merge',
          'group-v1-migration',
          'group-v2-change',
          'keychange',
          'message-history-unsynced',
          'profile-change',
          'story',
          'universal-timer-notification',
          'verified-change'
        )
      ), mentionsMe INTEGER NOT NULL DEFAULT 0, isGroupLeaveEvent INTEGER
      GENERATED ALWAYS AS (
        type IS 'group-v2-change' AND
        json_array_length(json_extract(json, '$.groupV2Change.details')) IS 1 AND
        json_extract(json, '$.groupV2Change.details[0].type') IS 'member-remove' AND
        json_extract(json, '$.groupV2Change.from') IS NOT NULL AND
        json_extract(json, '$.groupV2Change.from') IS json_extract(json, '$.groupV2Change.details[0].aci')
      ), isGroupLeaveEventFromOther INTEGER
      GENERATED ALWAYS AS (
        isGroupLeaveEvent IS 1
        AND
        isChangeCreatedByUs IS 0
      ), callId TEXT
      GENERATED ALWAYS AS (
        json_extract(json, '$.callId')
      ), shouldAffectPreview INTEGER
      GENERATED ALWAYS AS (
    type IS NULL
    OR
    type NOT IN (
      'change-number-notification',
      'contact-removed-notification',
      'conversation-merge',
      'group-v1-migration',
      'keychange',
      'message-history-unsynced',
      'profile-change',
      'story',
      'universal-timer-notification',
      'verified-change'
    )
    AND NOT (
      type IS 'message-request-response-event'
      AND json_extract(json, '$.messageRequestResponseEvent') IN ('ACCEPT', 'BLOCK', 'UNBLOCK')
    )
  ), shouldAffectActivity INTEGER
      GENERATED ALWAYS AS (
    type IS NULL
    OR
    type NOT IN (
      'change-number-notification',
      'contact-removed-notification',
      'conversation-merge',
      'group-v1-migration',
      'keychange',
      'message-history-unsynced',
      'profile-change',
      'story',
      'universal-timer-notification',
      'verified-change'
    )
    AND NOT (
      type IS 'message-request-response-event'
      AND json_extract(json, '$.messageRequestResponseEvent') IN ('ACCEPT', 'BLOCK', 'UNBLOCK')
    )
  ), isAddressableMessage INTEGER
      GENERATED ALWAYS AS (
        type IS NULL
        OR
        type IN (
          'incoming',
          'outgoing'
        )
      ), timestamp INTEGER, received_at_ms INTEGER, unidentifiedDeliveryReceived INTEGER, serverTimestamp INTEGER, source TEXT, isSearchable INT 
      GENERATED ALWAYS AS (isViewOnce IS NOT 1 AND storyId IS NULL) VIRTUAL, searchableText TEXT GENERATED ALWAYS AS (
      CASE
        WHEN json->'poll' IS NOT NULL THEN json->'poll'->>'question'
        ELSE body
      END
      ) VIRTUAL, hasUnreadPollVotes INTEGER NOT NULL DEFAULT 0, hasExpireTimer INTEGER NOT NULL
    GENERATED ALWAYS AS (COALESCE(expireTimer, 0) > 0) VIRTUAL, hasPreviews INTEGER NOT NULL
      GENERATED ALWAYS AS (
        IFNULL(json_array_length(json, '$.preview'), 0) > 0
      ), hasContacts INTEGER NOT NULL
      GENERATED ALWAYS AS (
        IFNULL(json_array_length(json, '$.contact'), 0) > 0
      ))
table	messages_fts	messages_fts	CREATE VIRTUAL TABLE messages_fts USING fts5(
      body,
      tokenize = 'signal_tokenizer'
    )
table	messages_fts_config	messages_fts_config	CREATE TABLE 'messages_fts_config'(k PRIMARY KEY, v) WITHOUT ROWID
table	messages_fts_content	messages_fts_content	CREATE TABLE 'messages_fts_content'(id INTEGER PRIMARY KEY, c0)
table	messages_fts_data	messages_fts_data	CREATE TABLE 'messages_fts_data'(id INTEGER PRIMARY KEY, block BLOB)
table	messages_fts_docsize	messages_fts_docsize	CREATE TABLE 'messages_fts_docsize'(id INTEGER PRIMARY KEY, sz BLOB)
table	messages_fts_idx	messages_fts_idx	CREATE TABLE 'messages_fts_idx'(segid, term, pgno, PRIMARY KEY(segid, term)) WITHOUT ROWID
table	notificationProfiles	notificationProfiles	CREATE TABLE notificationProfiles(
      id TEXT PRIMARY KEY NOT NULL,

      name TEXT NOT NULL,
      emoji TEXT,
      /* A numeric representation of a color, like 0xAARRGGBB */
      color INTEGER NOT NULL,

      createdAtMs INTEGER NOT NULL,

      allowAllCalls INTEGER NOT NULL,
      allowAllMentions INTEGER NOT NULL,

      /* A JSON array of conversationId strings */
      allowedMembersJson TEXT NOT NULL,
      scheduleEnabled INTEGER NOT NULL,

      /* 24-hour clock int, 0000-2359 (e.g., 15, 900, 1130, 2345) */
      scheduleStartTime INTEGER,
      scheduleEndTime INTEGER,

      /* A JSON object with true/false for each of the numbers in the Protobuf enum */
      scheduleDaysEnabledJson TEXT,
      deletedAtTimestampMs INTEGER,

      storageID TEXT,
      storageVersion INTEGER,
      storageUnknownFields BLOB,
      storageNeedsSync INTEGER NOT NULL DEFAULT 0
    ) STRICT
table	pinnedMessages	pinnedMessages	CREATE TABLE pinnedMessages (
     	id               INTEGER PRIMARY KEY AUTOINCREMENT,
     	conversationId   TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
     	messageId        TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     	pinnedAt         INTEGER NOT NULL,
     	expiresAt        INTEGER,
     	UNIQUE (conversationId, messageId)
    ) STRICT
table	preKeys	preKeys	CREATE TABLE preKeys(
      id STRING PRIMARY KEY ASC,
      json TEXT
    , ourServiceId NUMBER
      GENERATED ALWAYS AS (json_extract(json, '$.ourServiceId')))
table	profiles	profiles	CREATE TABLE profiles (
      conversationId TEXT NOT NULL
        REFERENCES conversations(id) ON DELETE CASCADE,
      etag BLOB,
      etagProfileKeyVersion TEXT,
      etagStateHash BLOB,

      PRIMARY KEY (conversationId)
    ) STRICT
table	reactions	reactions	CREATE TABLE reactions(
      conversationId STRING,
      emoji STRING,
      fromId STRING,
      messageReceivedAt INTEGER,
      targetAuthorAci STRING,
      targetTimestamp INTEGER,
      unread INTEGER
    , messageId STRING, timestamp NUMBER)
table	recentEmojis	recentEmojis	CREATE TABLE recentEmojis (
      emoji TEXT NOT NULL PRIMARY KEY,
      lastUsedAt INTEGER NOT NULL
    ) STRICT
table	recentGifs	recentGifs	CREATE TABLE recentGifs (
      id TEXT NOT NULL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      previewMedia_url TEXT NOT NULL,
      previewMedia_width INTEGER NOT NULL,
      previewMedia_height INTEGER NOT NULL,
      attachmentMedia_url TEXT NOT NULL,
      attachmentMedia_width INTEGER NOT NULL,
      attachmentMedia_height INTEGER NOT NULL,
      lastUsedAt INTEGER NOT NULL
    ) STRICT
table	sendLogMessageIds	sendLogMessageIds	CREATE TABLE sendLogMessageIds(
      payloadId INTEGER NOT NULL,

      messageId STRING NOT NULL,

      PRIMARY KEY (payloadId, messageId),

      CONSTRAINT sendLogMessageIdsForeignKey
        FOREIGN KEY (payloadId)
        REFERENCES sendLogPayloads(id)
        ON DELETE CASCADE
    )
table	sendLogPayloads	sendLogPayloads	CREATE TABLE sendLogPayloads(
      id INTEGER PRIMARY KEY ASC,

      timestamp INTEGER NOT NULL,
      contentHint INTEGER NOT NULL,
      proto BLOB NOT NULL
    , urgent INTEGER, hasPniSignatureMessage INTEGER DEFAULT 0 NOT NULL)
table	sendLogRecipients	sendLogRecipients	CREATE TABLE sendLogRecipients(
      payloadId INTEGER NOT NULL,

      recipientServiceId STRING NOT NULL,
      deviceId INTEGER NOT NULL,

      PRIMARY KEY (payloadId, recipientServiceId, deviceId),

      CONSTRAINT sendLogRecipientsForeignKey
        FOREIGN KEY (payloadId)
        REFERENCES sendLogPayloads(id)
        ON DELETE CASCADE
    )
table	senderKeys	senderKeys	CREATE TABLE senderKeys(
      id TEXT PRIMARY KEY NOT NULL,
      senderId TEXT NOT NULL,
      distributionId TEXT NOT NULL,
      data BLOB NOT NULL,
      lastUpdatedDate NUMBER NOT NULL
    )
table	sessions	sessions	CREATE TABLE sessions (
      id TEXT NOT NULL PRIMARY KEY,
      ourServiceId TEXT NOT NULL,
      serviceId TEXT NOT NULL,
      conversationId TEXT NOT NULL,
      deviceId INTEGER NOT NULL,
      record BLOB NOT NULL
    ) STRICT
table	signedPreKeys	signedPreKeys	CREATE TABLE signedPreKeys(
      id STRING PRIMARY KEY ASC,
      json TEXT
    , ourServiceId NUMBER
      GENERATED ALWAYS AS (json_extract(json, '$.ourServiceId')))
table	sqlite_sequence	sqlite_sequence	CREATE TABLE sqlite_sequence(name,seq)
table	sqlite_stat1	sqlite_stat1	CREATE TABLE sqlite_stat1(tbl,idx,stat)
table	sqlite_stat4	sqlite_stat4	CREATE TABLE sqlite_stat4(tbl,idx,neq,nlt,ndlt,sample)
table	sticker_packs	sticker_packs	CREATE TABLE sticker_packs(
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL,

      author STRING,
      coverStickerId INTEGER,
      createdAt INTEGER,
      downloadAttempts INTEGER,
      installedAt INTEGER,
      lastUsed INTEGER,
      status STRING,
      stickerCount INTEGER,
      title STRING
    , attemptedStatus STRING, position INTEGER DEFAULT 0 NOT NULL, storageID STRING, storageVersion INTEGER, storageUnknownFields BLOB, storageNeedsSync
    INTEGER DEFAULT 0 NOT NULL)
table	sticker_references	sticker_references	CREATE TABLE sticker_references(
      messageId STRING,
      packId TEXT, stickerId INTEGER NOT NULL DEFAULT -1, isUnresolved INTEGER NOT NULL DEFAULT 0,
      CONSTRAINT sticker_references_fk
        FOREIGN KEY(packId)
        REFERENCES sticker_packs(id)
        ON DELETE CASCADE
    )
table	stickers	stickers	CREATE TABLE stickers(
      id INTEGER NOT NULL,
      packId TEXT NOT NULL,

      emoji STRING,
      height INTEGER,
      isCoverOnly INTEGER,
      lastUsed INTEGER,
      path STRING,
      width INTEGER, version INTEGER NOT NULL DEFAULT 1, localKey TEXT, size INTEGER,

      PRIMARY KEY (id, packId),
      CONSTRAINT stickers_fk
        FOREIGN KEY (packId)
        REFERENCES sticker_packs(id)
        ON DELETE CASCADE
    )
table	storyDistributionMembers	storyDistributionMembers	CREATE TABLE storyDistributionMembers(
      listId STRING NOT NULL REFERENCES storyDistributions(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
      serviceId STRING NOT NULL,

      PRIMARY KEY (listId, serviceId)
    )
table	storyDistributions	storyDistributions	CREATE TABLE storyDistributions(
      id STRING PRIMARY KEY NOT NULL,
      name TEXT,

      senderKeyInfoJson STRING
    , deletedAtTimestamp INTEGER, allowsReplies INTEGER, isBlockList INTEGER, storageID STRING, storageVersion INTEGER, storageUnknownFields BLOB, storageNeedsSync INTEGER)
table	storyReads	storyReads	CREATE TABLE storyReads (
      authorId STRING NOT NULL,
      conversationId STRING NOT NULL,
      storyId STRING NOT NULL,
      storyReadDate NUMBER NOT NULL,

      PRIMARY KEY (authorId, storyId)
    )
table	syncTasks	syncTasks	CREATE TABLE syncTasks(
      id TEXT PRIMARY KEY NOT NULL,
      attempts INTEGER NOT NULL,
      createdAt INTEGER NOT NULL,
      data TEXT NOT NULL,
      envelopeId TEXT NOT NULL,
      sentAt INTEGER NOT NULL,
      type TEXT NOT NULL
    ) STRICT
table	uninstalled_sticker_packs	uninstalled_sticker_packs	CREATE TABLE uninstalled_sticker_packs (
      id STRING NOT NULL PRIMARY KEY,
      uninstalledAt NUMBER NOT NULL,
      storageID STRING,
      storageVersion NUMBER,
      storageUnknownFields BLOB,
      storageNeedsSync INTEGER NOT NULL
    )
table	unprocessed	unprocessed	CREATE TABLE unprocessed(
      id TEXT NOT NULL PRIMARY KEY ASC,
      type INTEGER NOT NULL,
      timestamp INTEGER NOT NULL,
      attempts INTEGER NOT NULL,
      receivedAtCounter INTEGER NOT NULL,
      urgent INTEGER NOT NULL,
      story INTEGER NOT NULL,
      serverGuid TEXT NOT NULL,
      serverTimestamp INTEGER NOT NULL,
      isEncrypted INTEGER NOT NULL,
      content BLOB NOT NULL,
      messageAgeSec INTEGER NOT NULL,
      destinationServiceId TEXT NOT NULL,

      -- Not present for 1:1 messages and not sealed messages
      groupId TEXT,

      -- Not present for sealed envelopes
      reportingToken BLOB,
      source TEXT,
      sourceServiceId TEXT,
      updatedPni TEXT
    , sourceDevice INTEGER, receivedAtDate INTEGER DEFAULT 0 NOT NULL) STRICT
trigger	attachment_downloads_backup_job_delete	attachment_downloads	CREATE TRIGGER attachment_downloads_backup_job_delete
      AFTER DELETE ON attachment_downloads
      WHEN OLD.originalSource = 'backup_import'
      BEGIN
        UPDATE attachment_downloads_backup_stats SET
          completedBytes = completedBytes + OLD.ciphertextSize
        WHERE id = 0;
      END
trigger	attachment_downloads_backup_job_insert	attachment_downloads	CREATE TRIGGER attachment_downloads_backup_job_insert
      AFTER INSERT ON attachment_downloads
      WHEN NEW.originalSource = 'backup_import'
      BEGIN
        UPDATE attachment_downloads_backup_stats SET
          totalBytes = totalBytes + NEW.ciphertextSize;
      END
trigger	attachment_downloads_backup_job_update	attachment_downloads	CREATE TRIGGER attachment_downloads_backup_job_update
      AFTER UPDATE OF ciphertextSize ON attachment_downloads
      WHEN NEW.originalSource = 'backup_import'
      BEGIN
        UPDATE attachment_downloads_backup_stats SET
          totalBytes = MAX(0, totalBytes - OLD.ciphertextSize + NEW.ciphertextSize)
        WHERE id = 0;
      END
trigger	messages_on_delete	messages	CREATE TRIGGER messages_on_delete AFTER DELETE ON messages BEGIN
        DELETE FROM messages_fts WHERE rowid = old.rowid;
        DELETE FROM sendLogPayloads WHERE id IN (
          SELECT payloadId FROM sendLogMessageIds
          WHERE messageId = old.id
        );
        DELETE FROM reactions WHERE rowid IN (
          SELECT rowid FROM reactions
          WHERE messageId = old.id
        );
        DELETE FROM storyReads WHERE storyId = old.storyId;
      END
trigger	messages_on_insert	messages	CREATE TRIGGER messages_on_insert AFTER INSERT ON messages
    WHEN new.isSearchable IS 1
    BEGIN
      INSERT INTO messages_fts
      (rowid, body)
      VALUES
      (new.rowid, new.searchableText);
    END
trigger	messages_on_insert_insert_mentions	messages	CREATE TRIGGER messages_on_insert_insert_mentions AFTER INSERT ON messages
      BEGIN
        INSERT INTO mentions (messageId, mentionAci, start, length)
        
  SELECT messages.id, bodyRanges.value ->> 'mentionAci' as mentionAci,
    bodyRanges.value ->> 'start' as start,
    bodyRanges.value ->> 'length' as length
  FROM messages, json_each(messages.json ->> 'bodyRanges') as bodyRanges
  WHERE bodyRanges.value ->> 'mentionAci' IS NOT NULL

        AND messages.id = new.id;
      END
trigger	messages_on_update	messages	CREATE TRIGGER messages_on_update AFTER UPDATE ON messages
    WHEN
      new.isSearchable IS 1 AND old.searchableText IS NOT new.searchableText
    BEGIN
      UPDATE messages_fts SET body = new.searchableText WHERE rowId = new.rowId;
    END
trigger	messages_on_update_update_mentions	messages	CREATE TRIGGER messages_on_update_update_mentions AFTER UPDATE ON messages
    BEGIN
      DELETE FROM mentions WHERE messageId = new.id;
      INSERT INTO mentions (messageId, mentionAci, start, length)
      
    SELECT messages.id, bodyRanges.value ->> 'mentionAci' as mentionAci,
      bodyRanges.value ->> 'start' as start,
      bodyRanges.value ->> 'length' as length
    FROM messages, json_each(messages.json ->> 'bodyRanges') as bodyRanges
    WHERE bodyRanges.value ->> 'mentionAci' IS NOT NULL
  
      AND messages.id = new.id;
    END
trigger	messages_on_view_once_update	messages	CREATE TRIGGER messages_on_view_once_update AFTER UPDATE ON messages
    WHEN
      new.body IS NOT NULL AND new.isViewOnce = 1
    BEGIN
      DELETE FROM messages_fts WHERE rowid = old.rowid;
    END
