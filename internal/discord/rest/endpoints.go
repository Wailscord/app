package rest

type EndpointSet struct{}

var Endpoints EndpointSet

func (EndpointSet) User(userID string) string {
	return "/users/" + userID
}

func (EndpointSet) UserRelationships(userID string) string {
	if userID == "" {
		userID = "@me"
	}
	return "/users/" + userID + "/relationships"
}

func (EndpointSet) UserRelationship(userID string) string {
	return "/users/@me/relationships/" + userID
}

func (EndpointSet) UserBulkRelationships() string {
	return "/users/@me/relationships/bulk"
}

func (EndpointSet) UserGameRelationship(gameRelationship, p1 string) string {
	return "/users/@me/game-relationships/" + gameRelationship + "/" + p1
}

func (EndpointSet) UserProfile(userID string) string {
	return "/users/" + userID + "/profile"
}

func (EndpointSet) UserBadges(userID string) string {
	return "/users/" + userID + "/badges"
}

func (EndpointSet) UserBadge(userID, badgeID string) string {
	return "/users/" + userID + "/badges/" + badgeID
}

func (EndpointSet) UserBadgeSettings() string {
	return "/users/@me/badges/settings"
}

func (EndpointSet) UserBadgeAck(badgeID string) string {
	return "/users/@me/badges/" + badgeID + "/acknowledge"
}

func (EndpointSet) UserProfileWidgets() string {
	return "/users/@me/widgets"
}

func (EndpointSet) UserProfileSuggestedGames() string {
	return "/users/@me/widgets/suggested-games"
}

func (EndpointSet) UserProfileWidgetClipUpload() string {
	return "/users/@me/widgets/clips/upload"
}

func (EndpointSet) WidgetConfigsFeatured() string {
	return "/widget-configs/featured"
}

func (EndpointSet) WidgetConfigsDeveloper() string {
	return "/widget-configs/developer"
}

func (EndpointSet) ApplicationWidgetConfigs(applicationID string) string {
	return "/applications/" + applicationID + "/widget-configs"
}

func (EndpointSet) ApplicationWidgetRefresh(applicationID string) string {
	return "/applications/" + applicationID + "/widget/refresh"
}

func (EndpointSet) UserGuildProfile(guildID, profile string) string {
	return "/guilds/" + guildID + "/profile/" + profile
}

func (EndpointSet) UserChannels() string {
	return "/users/@me/channels"
}

func (EndpointSet) UserChannelsBulkLeave() string {
	return "/users/@me/channels/bulk-leave"
}

func (EndpointSet) UserGroupDMShell() string {
	return "/users/@me/channels/group-dm-shell"
}

func (EndpointSet) UserWishlist(wishlist string) string {
	return "/wishlists/" + wishlist
}

func (EndpointSet) UserWishlistPatch(wishlist string) string {
	return "/users/@me/wishlists/" + wishlist
}

func (EndpointSet) UserWishlistItems() string {
	return "/users/@me/wishlist/items"
}

func (EndpointSet) UserWishlistItem(wishlist, itemID string) string {
	return "/users/@me/wishlists/" + wishlist + "/items/" + itemID
}

func (EndpointSet) UserApplicationIdentities(userID string) string {
	return "/users/" + userID + "/application-identities"
}

func (EndpointSet) UserWishlistRecommendations() string {
	return "/wishlist/gift-recommendations"
}

func (EndpointSet) GiftIntentDismissals() string {
	return "/users/@me/gift-intent-dismissals"
}

func (EndpointSet) SelfApplicationIdentityConfig(applicationIdentity, p1 string) string {
	return "/users/@me/application-identities/" + applicationIdentity + "/" + p1 + "/config"
}

func (EndpointSet) DMChannel(userID string) string {
	return "/users/@me/dms/" + userID
}

func (EndpointSet) UserSettingsProto(settingsType string) string {
	return "/users/@me/settings-proto/" + settingsType
}

func (EndpointSet) UserActivityMetadata(userID, sessionID, activityID string) string {
	return "/users/" + userID + "/sessions/" + sessionID + "/activities/" + activityID + "/metadata"
}

func (EndpointSet) UserActivityJoin(userID, sessionID, activityID string) string {
	return "/users/" + userID + "/sessions/" + sessionID + "/activities/" + activityID + "/1"
}

func (EndpointSet) UserActivityStatistics() string {
	return "/users/@me/activities/statistics/applications"
}

func (EndpointSet) UserActivitySubscribe() string {
	return "/users/@me/activities/subscribe"
}

func (EndpointSet) ApplicationActivityStatistics(applicationID string) string {
	return "/activities/statistics/applications/" + applicationID
}

func (EndpointSet) Activities() string {
	return "/activities"
}

func (EndpointSet) NetworkingToken() string {
	return "/networking/token"
}

func (EndpointSet) UserGamesNotifications() string {
	return "/users/@me/settings/game-notifications"
}

func (EndpointSet) UserGamesNotificationsOverrides() string {
	return "/users/@me/settings/game-notifications/overrides"
}

func (EndpointSet) PlatformApplication() string {
	return "/platform-application"
}

func (EndpointSet) RobloxApplicationsSupplementalData() string {
	return "/roblox-applications-supplemental-data"
}

func (EndpointSet) GuildFeatureAck(guildID, entityID, readStateType string) string {
	return "/guilds/" + guildID + "/ack/" + readStateType + "/" + entityID
}

func (EndpointSet) UserNonChannelAck(entityID, readStateType string) string {
	return "/users/@me/" + readStateType + "/" + entityID + "/ack"
}

func (EndpointSet) ConjureProjectAck(projectID, ack string) string {
	return "/conjuring/projects/" + projectID + "/ack/" + ack
}

func (EndpointSet) BulkAck() string {
	return "/read-states/ack-bulk"
}

func (EndpointSet) DMSettingsUpsellAck(guildID string) string {
	return "/users/@me/guilds/" + guildID + "/member/ack-dm-upsell-settings"
}

func (EndpointSet) GuildChannels(guildID string) string {
	return "/guilds/" + guildID + "/channels"
}

func (EndpointSet) GuildMembers(guildID string) string {
	return "/guilds/" + guildID + "/members"
}

func (EndpointSet) GuildMember(guildID, memberID string) string {
	return "/guilds/" + guildID + "/members/" + memberID
}

func (EndpointSet) GuildMemberNick(guildID, memberID string) string {
	return "/guilds/" + guildID + "/members/" + memberID + "/nick"
}

func (EndpointSet) GuildMemberAvatar(guildID, userID, avatar, ext string) string {
	return "/guilds/" + guildID + "/users/" + userID + "/avatars/" + avatar + "." + ext
}

func (EndpointSet) SetGuildMember(guildID string) string {
	return "/guilds/" + guildID + "/members/@me"
}

func (EndpointSet) GameNotificationSettings() string {
	return "/users/@me/notification-settings/muted-games"
}

func (EndpointSet) GameNotificationSettingUpdate(mutedGameID string) string {
	return "/users/@me/notification-settings/muted-games/" + mutedGameID
}

func (EndpointSet) GuildJoin(guildID string) string {
	return "/guilds/" + guildID + "/members/@me"
}

func (EndpointSet) GuildLeave(guildID string) string {
	return "/users/@me/guilds/" + guildID
}

func (EndpointSet) GuildIntegrations(guildID string) string {
	return "/guilds/" + guildID + "/integrations"
}

func (EndpointSet) GuildIntegration(guildID, integrationID string) string {
	return "/guilds/" + guildID + "/integrations/" + integrationID
}

func (EndpointSet) GuildIntegrationSync(guildID, integrationID string) string {
	return "/guilds/" + guildID + "/integrations/" + integrationID + "/sync"
}

func (EndpointSet) GuildMigrateCommandScope(guildID string) string {
	return "/guilds/" + guildID + "/migrate-command-scope"
}

func (EndpointSet) GuildBansSearch(guildID string) string {
	return "/guilds/" + guildID + "/bans/search"
}

func (EndpointSet) GuildBans(guildID string) string {
	return "/guilds/" + guildID + "/bans"
}

func (EndpointSet) GuildBan(guildID, ban string) string {
	return "/guilds/" + guildID + "/bans/" + ban
}

func (EndpointSet) GuildRoles(guildID string) string {
	return "/guilds/" + guildID + "/roles"
}

func (EndpointSet) GuildRoleMemberCounts(guildID string) string {
	return "/guilds/" + guildID + "/roles/member-counts"
}

func (EndpointSet) GuildRoleConnectionsConfigurations(guildID string) string {
	return "/guilds/" + guildID + "/roles/connections-configurations"
}

func (EndpointSet) GuildRoleMemberIDs(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID + "/member-ids"
}

func (EndpointSet) GuildRole(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID
}

func (EndpointSet) GuildRoleMembers(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID + "/members"
}

func (EndpointSet) GuildRoleConnectionsEligibility(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID + "/connections/eligibility"
}

func (EndpointSet) GuildRoleConnectionsAssign(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID + "/connections/assign"
}

func (EndpointSet) GuildRoleConnectionsUnassign(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID + "/connections/unassign"
}

func (EndpointSet) GuildOnboarding(guildID string) string {
	return "/guilds/" + guildID + "/onboarding"
}

func (EndpointSet) GuildOnboardingAllowedApplications(guildID string) string {
	return "/guilds/" + guildID + "/onboarding/allowed-applications"
}

func (EndpointSet) GuildOnboardingPrompt(guildID, onboardingPrompt string) string {
	return "/guilds/" + guildID + "/onboarding-prompts/" + onboardingPrompt
}

func (EndpointSet) GuildOnboardingResponses(guildID string) string {
	return "/guilds/" + guildID + "/onboarding-responses"
}

func (EndpointSet) RoleIcon(roleID, icon string) string {
	return "/roles/" + roleID + "/icons/" + icon + ".png"
}

func (EndpointSet) GuildInstantInvites(guildID string) string {
	return "/guilds/" + guildID + "/invites"
}

func (EndpointSet) GuildWidget(guildID string) string {
	return "/guilds/" + guildID + "/widget"
}

func (EndpointSet) GuildVanityURL(guildID string) string {
	return "/guilds/" + guildID + "/vanity-url"
}

func (EndpointSet) GuildMFA(guildID string) string {
	return "/guilds/" + guildID + "/mfa"
}

func (EndpointSet) GuildPrune(guildID string) string {
	return "/guilds/" + guildID + "/prune"
}

func (EndpointSet) GuildPruneV2(guildID string) string {
	return "/guilds/" + guildID + "/prune/v2"
}

func (EndpointSet) GuildIcon(guildID, icon, ext string) string {
	if ext == "" {
		ext = "jpg"
	}
	return "/guilds/" + guildID + "/icons/" + icon + "." + ext
}

func (EndpointSet) GuildTemplateIcon(templateID, icon, ext string) string {
	if ext == "" {
		ext = "jpg"
	}
	return "/templates/" + templateID + "/icons/" + icon + "." + ext
}

func (EndpointSet) GuildDiscoveryChecklist(guildID string) string {
	return "/guilds/" + guildID + "/discovery-checklist"
}

func (EndpointSet) GuildDiscoveryRequirements(guildID string) string {
	return "/guilds/" + guildID + "/discovery-requirements"
}

func (EndpointSet) GuildEmojis(guildID string) string {
	return "/guilds/" + guildID + "/emojis"
}

func (EndpointSet) GuildOfficialMessages(guildID string) string {
	return "/guilds/" + guildID + "/messages/official"
}

func (EndpointSet) GuildEmoji(guildID, emojiID string) string {
	return "/guilds/" + guildID + "/emojis/" + emojiID
}

func (EndpointSet) GuildAuditLog(guildID string) string {
	return "/guilds/" + guildID + "/audit-logs"
}

func (EndpointSet) GuildAnalyticsOverview(guildID string) string {
	return "/guilds/" + guildID + "/analytics/overview"
}

func (EndpointSet) GuildAnalyticsEngagementOverview(guildID string) string {
	return "/guilds/" + guildID + "/analytics/engagement/overview"
}

func (EndpointSet) GuildAnalyticsGrowthActivationOverview(guildID string) string {
	return "/guilds/" + guildID + "/analytics/growth-activation/overview"
}

func (EndpointSet) GuildAnalyticsGrowthActivationRetention(guildID string) string {
	return "/guilds/" + guildID + "/analytics/growth-activation/retention"
}

func (EndpointSet) GuildTopGames(guildID string) string {
	return "/guilds/" + guildID + "/top-games"
}

func (EndpointSet) GuildTopReadChannels(guildID string) string {
	return "/guilds/" + guildID + "/top-read-channels"
}

func (EndpointSet) Emoji(emojiID, ext string) string {
	return "/emojis/" + emojiID + "." + ext
}

func (EndpointSet) EmojiGuildData(emojiID string) string {
	return "/emojis/" + emojiID + "/guild"
}

func (EndpointSet) EmojiSourceData(emojiID string) string {
	return "/emojis/" + emojiID + "/source"
}

func (EndpointSet) EmojiPacks() string {
	return "/emoji-packs"
}

func (EndpointSet) TopEmojisForGuild(guildID string) string {
	return "/guilds/" + guildID + "/top-emojis"
}

func (EndpointSet) GuildSplash(guildID, splashe string) string {
	return "/guilds/" + guildID + "/splashes/" + splashe + ".jpg"
}

func (EndpointSet) GuildDiscoverySplash(guildID, discoverySplashe string) string {
	return "/guilds/" + guildID + "/discovery-splashes/" + discoverySplashe + ".jpg"
}

func (EndpointSet) GuildBanner(guildID, banner, ext string) string {
	return "/guilds/" + guildID + "/banners/" + banner + "." + ext
}

func (EndpointSet) GuildHomeSettings(guildID string) string {
	return "/guilds/" + guildID + "/new-member-welcome"
}

func (EndpointSet) GuildConfigGates(guildID string) string {
	return "/guilds/" + guildID + "/config-gates"
}

func (EndpointSet) ResourceChannel(guildID, resourceChannelID string) string {
	return "/guilds/" + guildID + "/resource-channels/" + resourceChannelID
}

func (EndpointSet) NewMemberAction(guildID, newMemberActionID string) string {
	return "/guilds/" + guildID + "/new-member-actions/" + newMemberActionID
}

func (EndpointSet) GuildResourceChannelsIcon(guildID, avatar, ext string) string {
	if ext == "" {
		ext = "jpg"
	}
	return "/guilds/" + guildID + "/avatars/" + avatar + "." + ext
}

func (EndpointSet) GuildNewMemberActionsIcon(guildID, avatar, ext string) string {
	if ext == "" {
		ext = "jpg"
	}
	return "/guilds/" + guildID + "/avatars/" + avatar + "." + ext
}

func (EndpointSet) GuildMemberActions(guildID string) string {
	return "/guilds/" + guildID + "/new-member-actions"
}

func (EndpointSet) GuildMemberActionUpdate(guildID, newMemberActionID string) string {
	return "/guilds/" + guildID + "/new-member-action/" + newMemberActionID
}

func (EndpointSet) GuildHomeHeader(guildID, homeHeader string) string {
	return "/guilds/" + guildID + "/home-headers/" + homeHeader + ".jpg"
}

func (EndpointSet) GuildWelcomeScreen(guildID string) string {
	return "/guilds/" + guildID + "/welcome-screen"
}

func (EndpointSet) GuildMemberVerification(guildID string) string {
	return "/guilds/" + guildID + "/member-verification"
}

func (EndpointSet) UserJoinRequestGuilds() string {
	return "/users/@me/join-request-guilds"
}

func (EndpointSet) GuildMemberRequestToJoin(guildID string) string {
	return "/guilds/" + guildID + "/requests/@me"
}

func (EndpointSet) GuildJoinRequests(guildID string) string {
	return "/guilds/" + guildID + "/requests"
}

func (EndpointSet) GuildJoinRequest(guildID, requestID string) string {
	return "/guilds/" + guildID + "/requests/" + requestID
}

func (EndpointSet) GuildJoinRequestAck(guildID, requestID string) string {
	return "/guilds/" + guildID + "/requests/" + requestID + "/ack"
}

func (EndpointSet) GuildJoinRequestsForUser(guildID, userID string) string {
	return "/guilds/" + guildID + "/requests/users/" + userID
}

func (EndpointSet) JoinRequest(joinRequestID string) string {
	return "/join-requests/" + joinRequestID
}

func (EndpointSet) JoinRequestInterview(joinRequestID string) string {
	return "/join-requests/" + joinRequestID + "/interview"
}

func (EndpointSet) Guilds() string {
	return "/guilds"
}

func (EndpointSet) Guild(guildID string) string {
	return "/guilds/" + guildID
}

func (EndpointSet) GuildBasic(guildID string) string {
	return "/guilds/" + guildID + "/basic"
}

func (EndpointSet) GuildSpace(guildID string) string {
	return "/guilds/" + guildID + "/space"
}

func (EndpointSet) GuildSpaceWidgetsHydrate(guildID string) string {
	return "/guilds/" + guildID + "/space/widgets/hydrate"
}

func (EndpointSet) GuildSpaceWidgetsCatalog(guildID string) string {
	return "/guilds/" + guildID + "/space/widgets/catalog"
}

func (EndpointSet) GuildSpaceSettings(guildID string) string {
	return "/guilds/" + guildID + "/space/settings"
}

func (EndpointSet) GuildPincode(guildID string) string {
	return "/guilds/" + guildID + "/pincode"
}

func (EndpointSet) GuildDelete(guildID string) string {
	return "/guilds/" + guildID + "/delete"
}

func (EndpointSet) Channels() string {
	return "/channels"
}

func (EndpointSet) ThreadsBulk() string {
	return "/threads/bulk"
}

func (EndpointSet) Channel(channelID string) string {
	return "/channels/" + channelID
}

func (EndpointSet) ThreadMember(channelID, userID string) string {
	if userID == "" {
		userID = "@me"
	}
	return "/channels/" + channelID + "/thread-members/" + userID
}

func (EndpointSet) ThreadMemberSettings(channelID string) string {
	return "/channels/" + channelID + "/thread-members/@me/settings"
}

func (EndpointSet) AllArchivedThreads(channelID, visibility string) string {
	return "/channels/" + channelID + "/threads/archived/" + visibility
}

func (EndpointSet) MyArchivedThreads(channelID string) string {
	return "/channels/" + channelID + "/users/@me/threads/archived/private"
}

func (EndpointSet) ThreadSearch(channelID string) string {
	return "/channels/" + channelID + "/threads/search"
}

func (EndpointSet) ForumPosts(channelID string) string {
	return "/channels/" + channelID + "/post-data"
}

func (EndpointSet) PartnerRequirements(partner string) string {
	return "/partners/" + partner + "/requirements"
}

func (EndpointSet) Avatar(userID, avatar, ext string) string {
	if ext == "" {
		ext = "jpg"
	}
	return "/users/" + userID + "/avatars/" + avatar + "." + ext
}

func (EndpointSet) ArchivedAvatar(avatar, archived, p2, ext string) string {
	if ext == "" {
		ext = "jpg"
	}
	return "/avatars/" + avatar + "/archived/" + archived + "/" + p2 + "." + ext
}

func (EndpointSet) UserBanner(userID, banner, ext string) string {
	return "/users/" + userID + "/banners/" + banner + "." + ext
}

func (EndpointSet) AvatarDecorationPresets(avatarDecorationPreset, ext string) string {
	if ext == "" {
		ext = "png"
	}
	return "/avatar-decoration-presets/" + avatarDecorationPreset + "." + ext
}

func (EndpointSet) LayoutSystem(layout, p1 string) string {
	return "/layouts/" + layout + "/" + p1
}

func (EndpointSet) LayoutSystemTemplate(templateID, p1 string) string {
	return "/templates/" + templateID + "/" + p1
}

func (EndpointSet) CollectiblesCategories() string {
	return "/collectibles-categories"
}

func (EndpointSet) CollectiblesCategoriesV2() string {
	return "/collectibles-categories/v2"
}

func (EndpointSet) CollectiblesSearch() string {
	return "/shop/search"
}

func (EndpointSet) CollectiblesClaim() string {
	return "/users/@me/claim-premium-collectibles-product"
}

func (EndpointSet) CollectiblesPurchases() string {
	return "/users/@me/collectibles-purchases"
}

func (EndpointSet) CollectiblesProducts(collectiblesProductID string) string {
	return "/collectibles-products/" + collectiblesProductID
}

func (EndpointSet) CollectiblesValidGiftRecipient() string {
	return "/users/@me/valid-collectibles-gift-recipient"
}

func (EndpointSet) CollectiblesValidGiftRecipientsBatch() string {
	return "/users/@me/valid-collectibles-gift-recipients-batch"
}

func (EndpointSet) CollectiblesMarketing() string {
	return "/users/@me/collectibles-marketing"
}

func (EndpointSet) CollectiblesCollectionSequencedOffers() string {
	return "/collectibles-collection-sequenced-offers"
}

func (EndpointSet) CollectiblesShop() string {
	return "/collectibles-shop"
}

func (EndpointSet) GuildMemberBanner(guildID, userID, banner, ext string) string {
	if ext == "" {
		ext = "png"
	}
	return "/guilds/" + guildID + "/users/" + userID + "/banners/" + banner + "." + ext
}

func (EndpointSet) SmartSearch(guildID string) string {
	return "/guilds/" + guildID + "/intelligence/search"
}

func (EndpointSet) SuggestedSearches(guildID string) string {
	return "/guilds/" + guildID + "/intelligence/search/suggestions"
}

func (EndpointSet) ChannelConversations(channelID string) string {
	return "/channels/" + channelID + "/conversations"
}

func (EndpointSet) ChannelConversation(channelID, conversationID string) string {
	return "/channels/" + channelID + "/conversations/" + conversationID
}

func (EndpointSet) ChannelConversationMessages(channelID, conversationID string) string {
	return "/channels/" + channelID + "/conversations/" + conversationID + "/messages"
}

func (EndpointSet) Messages(channelID string) string {
	return "/channels/" + channelID + "/messages"
}

func (EndpointSet) MessagesGreet(channelID string) string {
	return "/channels/" + channelID + "/greet"
}

func (EndpointSet) MessagesAnnouncement(channelID string) string {
	return "/channels/" + channelID + "/messages/announcement"
}

func (EndpointSet) Message(channelID, messageID string) string {
	return "/channels/" + channelID + "/messages/" + messageID
}

func (EndpointSet) MessageAck(channelID, messageID string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/ack"
}

func (EndpointSet) MessageCreateAttachmentUpload(channelID string) string {
	return "/channels/" + channelID + "/attachments"
}

func (EndpointSet) UpdateVoiceChannelStatus(channelID string) string {
	return "/channels/" + channelID + "/voice-status"
}

func (EndpointSet) ChannelVoiceHangout(channelID string) string {
	return "/channels/" + channelID + "/voice-hangout"
}

func (EndpointSet) VoiceHangoutBanner(voiceHangout, p1 string) string {
	return "/voice-hangouts/" + voiceHangout + "/" + p1
}

func (EndpointSet) GuildVoiceHangoutRecentImages(guildID string) string {
	return "/guilds/" + guildID + "/voice-hangout/recent-images"
}

func (EndpointSet) MessageDeleteUpload(uploadedFilename string) string {
	return "/attachments/" + uploadedFilename
}

func (EndpointSet) MessageCrosspost(channelID, messageID string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/crosspost"
}

func (EndpointSet) AITitle() string {
	return "/ai/title"
}

func (EndpointSet) AITranslate() string {
	return "/ai/translate"
}

func (EndpointSet) AIFixGrammar() string {
	return "/ai/fix-grammar"
}

func (EndpointSet) AITextTransform() string {
	return "/ai/text-transform"
}

func (EndpointSet) AISummarizeThread(summarizeThreadID string) string {
	return "/ai/summarize-thread/" + summarizeThreadID
}

func (EndpointSet) MessageLogPrivateChannels() string {
	return "/messages-log/private-channels/get"
}

func (EndpointSet) MessageLogGuildChannels() string {
	return "/messages-log/guild-channels/get"
}

func (EndpointSet) BackgroundSync() string {
	return "/users/@me/background-sync"
}

func (EndpointSet) MessagePreviews() string {
	return "/channels/preload-messages"
}

func (EndpointSet) PinsAck(channelID string) string {
	return "/channels/" + channelID + "/pins/ack"
}

func (EndpointSet) Pins(channelID string) string {
	return "/channels/" + channelID + "/messages/pins"
}

func (EndpointSet) Pin(channelID, pin string) string {
	return "/channels/" + channelID + "/messages/pins/" + pin
}

func (EndpointSet) InstantInvites(channelID string) string {
	return "/channels/" + channelID + "/invites"
}

func (EndpointSet) Typing(channelID string) string {
	return "/channels/" + channelID + "/typing"
}

func (EndpointSet) ChannelPermissionsOverwrite(channelID, permission string) string {
	return "/channels/" + channelID + "/permissions/" + permission
}

func (EndpointSet) ChannelRecipients(channelID string) string {
	return "/channels/" + channelID + "/recipients"
}

func (EndpointSet) ChannelRecipient(channelID, recipient string) string {
	return "/channels/" + channelID + "/recipients/" + recipient
}

func (EndpointSet) ChannelRecipientMe(channelID string) string {
	return "/channels/" + channelID + "/recipients/@me"
}

func (EndpointSet) ChannelRecipientRejectBatch() string {
	return "/channels/recipients/@me/batch-reject"
}

func (EndpointSet) ChannelIcon(channelID, icon string) string {
	return "/channels/" + channelID + "/icons/" + icon + ".jpg"
}

func (EndpointSet) ChannelConvert(channelID string) string {
	return "/channels/" + channelID + "/convert"
}

func (EndpointSet) ChannelAck(channelID string) string {
	return "/channels/" + channelID + "/messages/ack"
}

func (EndpointSet) ChannelStoreListing(channelID string) string {
	return "/channels/" + channelID + "/store-listing"
}

func (EndpointSet) ChannelStoreListingSKU(channelID, storeListingID string) string {
	return "/channels/" + channelID + "/store-listings/" + storeListingID
}

func (EndpointSet) ChannelEntitlementGrant(channelID string) string {
	return "/channels/" + channelID + "/store-listing/entitlement-grant"
}

func (EndpointSet) ChannelFollowers(channelID string) string {
	return "/channels/" + channelID + "/followers"
}

func (EndpointSet) ChannelFollowerStats(channelID string) string {
	return "/channels/" + channelID + "/follower-stats"
}

func (EndpointSet) ChannelFollowerMessageStats(channelID string) string {
	return "/channels/" + channelID + "/follower-message-stats"
}

func (EndpointSet) ChannelIntegration(channelID, integrationID string) string {
	return "/channels/" + channelID + "/integrations/" + integrationID
}

func (EndpointSet) ChannelSafetyWarningsAck(channelID string) string {
	return "/channels/" + channelID + "/safety-warnings/ack"
}

func (EndpointSet) ChannelBlockedUserWarningAck(channelID string) string {
	return "/channels/" + channelID + "/blocked-user-warning-dismissal"
}

func (EndpointSet) ChannelVoiceHistory(channelID string) string {
	return "/channels/" + channelID + "/voice-history"
}

func (EndpointSet) ForumTags(channelID string) string {
	return "/channels/" + channelID + "/tags"
}

func (EndpointSet) ForumTag(channelID, tagID string) string {
	return "/channels/" + channelID + "/tags/" + tagID
}

func (EndpointSet) FriendFinder() string {
	return "/friend-finder/find-friends"
}

func (EndpointSet) FriendSuggestions() string {
	return "/friend-suggestions"
}

func (EndpointSet) FriendSuggestion(friendSuggestion string) string {
	return "/friend-suggestions/" + friendSuggestion
}

func (EndpointSet) TutorialIndicators() string {
	return "/tutorial/indicators"
}

func (EndpointSet) TutorialIndicatorsSuppress() string {
	return "/tutorial/indicators/suppress"
}

func (EndpointSet) TutorialIndicator(indicator string) string {
	return "/tutorial/indicators/" + indicator
}

func (EndpointSet) Users() string {
	return "/users"
}

func (EndpointSet) Me() string {
	return "/users/@me"
}

func (EndpointSet) GravityAttachments() string {
	return "/users/@me/gravity-attachments"
}

func (EndpointSet) GravityAttachmentsUpload() string {
	return "/users/@me/gravity-attachments-upload"
}

func (EndpointSet) GravityItemsDehydrated() string {
	return "/users/@me/gravity-icymi"
}

func (EndpointSet) GravityItemsDehydratedLegacy() string {
	return "/users/@me/gravity-icymi-legacy"
}

func (EndpointSet) GravityRecommendedGuilds() string {
	return "/gravity-recommended-guilds"
}

func (EndpointSet) GravityItemsHydrate() string {
	return "/gravity-content"
}

func (EndpointSet) GravityCustomGuildScores() string {
	return "/gravity-custom-guild-score"
}

func (EndpointSet) GravityCustomScores() string {
	return "/gravity-custom-channel-scores"
}

func (EndpointSet) GravityJoinGuild() string {
	return "/guilds/gravity-join"
}

func (EndpointSet) GravityTopicGuilds() string {
	return "/gravity-topic-guilds"
}

func (EndpointSet) PomeloSuggestions() string {
	return "/users/@me/pomelo-suggestions"
}

func (EndpointSet) PomeloSuggestionsUnauthed() string {
	return "/unique-username/username-suggestions-unauthed"
}

func (EndpointSet) PomeloAttempt() string {
	return "/users/@me/pomelo-attempt"
}

func (EndpointSet) PomeloAttemptUnauthed() string {
	return "/unique-username/username-attempt-unauthed"
}

func (EndpointSet) PomeloCreate() string {
	return "/users/@me/pomelo"
}

func (EndpointSet) DeleteAccount() string {
	return "/users/@me/delete"
}

func (EndpointSet) DisableAccount() string {
	return "/users/@me/disable"
}

func (EndpointSet) Devices() string {
	return "/users/@me/devices"
}

func (EndpointSet) DevicesSyncToken() string {
	return "/users/@me/devices/sync-token"
}

func (EndpointSet) DevicesSync() string {
	return "/users/@me/devices/sync"
}

func (EndpointSet) Settings() string {
	return "/users/@me/settings"
}

func (EndpointSet) SettingsConsent() string {
	return "/users/@me/consent"
}

func (EndpointSet) Phone() string {
	return "/users/@me/phone"
}

func (EndpointSet) PhoneVerifyNoPassword() string {
	return "/users/@me/phone/verify"
}

func (EndpointSet) PhoneReverify() string {
	return "/users/@me/phone/reverify"
}

func (EndpointSet) FriendInvites() string {
	return "/users/@me/invites"
}

func (EndpointSet) VerifyPhone() string {
	return "/phone-verifications/verify"
}

func (EndpointSet) VerifyPhoneForTicket() string {
	return "/phone-verifications/validate-support-ticket"
}

func (EndpointSet) ResendPhone() string {
	return "/phone-verifications/resend"
}

func (EndpointSet) RecentAvatars() string {
	return "/users/@me/avatars"
}

func (EndpointSet) RecentAvatarsDelete(avatar string) string {
	return "/users/@me/avatars/" + avatar
}

func (EndpointSet) UnclaimedGames() string {
	return "/users/@me/unclaimed-games"
}

func (EndpointSet) UsersMeCustomThemes() string {
	return "/users/@me/custom-themes"
}

func (EndpointSet) Connections() string {
	return "/users/@me/connections"
}

func (EndpointSet) ConnectionsAuthorize(connectionID string) string {
	return "/connections/" + connectionID + "/authorize"
}

func (EndpointSet) ConnectionsSessionHandoff(connectionID string) string {
	return "/connections/" + connectionID + "/callback/session-handoff"
}

func (EndpointSet) ConnectionsCallback(connectionID string) string {
	return "/connections/" + connectionID + "/callback"
}

func (EndpointSet) Connection(connectionType, accountID string) string {
	return "/users/@me/connections/" + connectionType + "/" + accountID
}

func (EndpointSet) ConnectionRefresh(connectionType, accountID string) string {
	return "/users/@me/connections/" + connectionType + "/" + accountID + "/refresh"
}

func (EndpointSet) ConnectionSyncContacts() string {
	return "/users/@me/connections/contacts/@me/external-friend-list-entries"
}

func (EndpointSet) ConnectionAccessToken(connectionType, accountID string) string {
	return "/users/@me/connections/" + connectionType + "/" + accountID + "/access-token"
}

func (EndpointSet) ConnectionsLinkDispatchAuthCallback(connectionID string) string {
	return "/connections/" + connectionID + "/link-dispatch-auth-callback"
}

func (EndpointSet) XboxHandoff() string {
	return "/consoles/xbox-handoff"
}

func (EndpointSet) Notes() string {
	return "/users/@me/notes"
}

func (EndpointSet) Note(userID string) string {
	return "/users/@me/notes/" + userID
}

func (EndpointSet) Mentions() string {
	return "/users/@me/mentions"
}

func (EndpointSet) MentionsMessageID(mentionID string) string {
	return "/users/@me/mentions/" + mentionID
}

func (EndpointSet) Captcha() string {
	return "/users/@me/captcha/verify"
}

func (EndpointSet) CaptchaTest() string {
	return "/captcha/decider"
}

func (EndpointSet) VerifyAge() string {
	return "/age-verification/verify"
}

func (EndpointSet) VerifyAgeV2() string {
	return "/age-verification/verify/v2"
}

func (EndpointSet) AgeVerificationManualReview() string {
	return "/age-verification/manual-review"
}

func (EndpointSet) AgeVerificationSuspendedManualReview() string {
	return "/age-verification/suspended/manual-review"
}

func (EndpointSet) RegisterIncodeInterview() string {
	return "/age-verification/incode/interview"
}

func (EndpointSet) CreateIncodeSession() string {
	return "/age-verification/incode/session"
}

func (EndpointSet) AgeVerificationMethods() string {
	return "/age-verification/methods"
}

func (EndpointSet) AgeVerificationMethodsV2() string {
	return "/age-verification/methods/v2"
}

func (EndpointSet) AgeVerificationSuspendedMethodsV2() string {
	return "/age-verification/suspended/methods/v2"
}

func (EndpointSet) GoogleWalletRequest() string {
	return "/age-verification/google-wallet/request"
}

func (EndpointSet) GoogleWalletVerify() string {
	return "/age-verification/google-wallet/verify"
}

func (EndpointSet) GoogleWalletRequestSuspendedUser() string {
	return "/age-verification/google-wallet/suspended/request"
}

func (EndpointSet) GoogleWalletVerifySuspendedUser() string {
	return "/age-verification/google-wallet/suspended/verify"
}

func (EndpointSet) AgeSignal() string {
	return "/users/@me/age-signal"
}

func (EndpointSet) AgeSignalChallenge() string {
	return "/users/@me/age-signal/challenge"
}

func (EndpointSet) AgeSignalAttestKey() string {
	return "/users/@me/age-signal/attest-key"
}

func (EndpointSet) AppStoreConsentReinstate() string {
	return "/users/@me/app-store-consent/reinstate"
}

func (EndpointSet) AgeVerificationReactiveCheck() string {
	return "/users/@me/age-verification/check"
}

func (EndpointSet) AgeVerificationReset() string {
	return "/users/@me/age-verification/reset"
}

func (EndpointSet) Experiments() string {
	return "/experiments"
}

func (EndpointSet) Login() string {
	return "/auth/login"
}

func (EndpointSet) LoginGeneratedUser(generatedUserID string) string {
	return "/auth/login/generated-user/" + generatedUserID
}

func (EndpointSet) GeneratedPoolsForCurrentUser() string {
	return "/generated-pools/@me"
}

func (EndpointSet) GeneratedPoolByID(generatedPool string) string {
	return "/generated-pools/" + generatedPool
}

func (EndpointSet) LoginMFA(mfaType string) string {
	return "/auth/mfa/" + mfaType
}

func (EndpointSet) LoginSMSSend() string {
	return "/auth/mfa/sms/send"
}

func (EndpointSet) OneTimeLogin() string {
	return "/auth/one-time-login"
}

func (EndpointSet) RemoteAuthInitialize() string {
	return "/users/@me/remote-auth"
}

func (EndpointSet) RemoteAuthCancel() string {
	return "/users/@me/remote-auth/cancel"
}

func (EndpointSet) RemoteAuthLogin() string {
	return "/users/@me/remote-auth/login"
}

func (EndpointSet) RemoteAuthFinish() string {
	return "/users/@me/remote-auth/finish"
}

func (EndpointSet) Logout() string {
	return "/auth/logout"
}

func (EndpointSet) Register() string {
	return "/auth/register"
}

func (EndpointSet) RegisterPhone() string {
	return "/auth/register/phone"
}

func (EndpointSet) ScorePassword() string {
	return "/auth/password/validate"
}

func (EndpointSet) MFAWebauthnCredentials() string {
	return "/users/@me/mfa/webauthn/credentials"
}

func (EndpointSet) WebauthnConditionalUIChallenge() string {
	return "/auth/conditional/start"
}

func (EndpointSet) WebauthnConditionalUILogin() string {
	return "/auth/conditional/finish"
}

func (EndpointSet) WebauthnPasswordlessChallenge() string {
	return "/auth/passwordless/start"
}

func (EndpointSet) MFAWebauthnCredential(credentialID string) string {
	return "/users/@me/mfa/webauthn/credentials/" + credentialID
}

func (EndpointSet) Invite(inviteCode string) string {
	return "/invites/" + inviteCode
}

func (EndpointSet) InviteFriendMembers(inviteID string) string {
	return "/invites/" + inviteID + "/friend-members"
}

func (EndpointSet) UnresolvedGuildTemplate(templateID string) string {
	return "/guilds/templates/" + templateID
}

func (EndpointSet) GuildTemplates(guildID string) string {
	return "/guilds/" + guildID + "/templates"
}

func (EndpointSet) GuildTemplate(guildID, templateID string) string {
	return "/guilds/" + guildID + "/templates/" + templateID
}

func (EndpointSet) Track() string {
	return "/science"
}

func (EndpointSet) Metrics() string {
	return "/metrics"
}

func (EndpointSet) MetricsV2() string {
	return "/metrics/v2"
}

func (EndpointSet) Sso() string {
	return "/sso"
}

func (EndpointSet) SsoToken() string {
	return "/sso-token"
}

func (EndpointSet) Verify() string {
	return "/auth/verify"
}

func (EndpointSet) AuthorizeIP() string {
	return "/auth/authorize-ip"
}

func (EndpointSet) AuthorizePayment() string {
	return "/billing/verify-purchase-request"
}

func (EndpointSet) VerifyResend() string {
	return "/auth/verify/resend"
}

func (EndpointSet) ForgotPassword() string {
	return "/auth/forgot"
}

func (EndpointSet) ResetPassword() string {
	return "/auth/reset"
}

func (EndpointSet) Regions(guildID string) string {
	if guildID == "" {
		return "/voice/regions"
	}
	return "/guilds/" + guildID + "/regions"
}

func (EndpointSet) DebugLog(debugLog, p1 string) string {
	return "/debug-logs/" + debugLog + "/" + p1
}

func (EndpointSet) DebugLogs(multi string) string {
	return "/debug-logs/multi/" + multi
}

func (EndpointSet) ReportV2() string {
	return "/reports"
}

func (EndpointSet) StageReport(channelID, messageID string) string {
	return "/reports/channels/" + channelID + "/messages/" + messageID
}

func (EndpointSet) ReportOptions() string {
	return "/report/options"
}

func (EndpointSet) Integrations() string {
	return "/integrations"
}

func (EndpointSet) IntegrationJoin(integrationID string) string {
	return "/integrations/" + integrationID + "/join"
}

func (EndpointSet) IntegrationApplicationIDsForMyGuilds() string {
	return "/users/@me/guilds/integration-application-ids"
}

func (EndpointSet) UserGuildSettingsBulk() string {
	return "/users/@me/guilds/settings"
}

func (EndpointSet) UserGuildSettings(guildID string) string {
	return "/users/@me/guilds/" + guildID + "/settings"
}

func (EndpointSet) GamesDetectable() string {
	return "/games/detectable"
}

func (EndpointSet) GamesBlocklist() string {
	return "/games/detectable/exclusions"
}

func (EndpointSet) NonGamesDetectable() string {
	return "/applications/non-games/detectable"
}

func (EndpointSet) Games() string {
	return "/games"
}

func (EndpointSet) GamesAutocomplete() string {
	return "/games/autocomplete"
}

func (EndpointSet) GamesTrending() string {
	return "/games/trending"
}

func (EndpointSet) GamesSearch() string {
	return "/games/search"
}

func (EndpointSet) ApplicationIcon(applicationID, appIcon string) string {
	return "/applications/" + applicationID + "/app-icons/" + appIcon + ".png"
}

func (EndpointSet) ApplicationRPC(applicationID string) string {
	return "/oauth2/applications/" + applicationID + "/rpc"
}

func (EndpointSet) ApplicationAssets(applicationID string) string {
	return "/oauth2/applications/" + applicationID + "/assets"
}

func (EndpointSet) ApplicationExternalAssets(applicationID string) string {
	return "/applications/" + applicationID + "/external-assets"
}

func (EndpointSet) OwnedApplicationBranches(applicationID string) string {
	return "/applications/" + applicationID + "/branches"
}

func (EndpointSet) OAuth2Authorize() string {
	return "/oauth2/authorize"
}

func (EndpointSet) OAuth2AuthorizeSamsung() string {
	return "/oauth2/samsung/authorize"
}

func (EndpointSet) OAuth2AuthorizeSamsungCallback() string {
	return "/oauth2/samsung/authorize/callback"
}

func (EndpointSet) OAuth2AuthorizeWebhookChannels() string {
	return "/oauth2/authorize/webhook-channels"
}

func (EndpointSet) OAuth2CurrentAuth() string {
	return "/oauth2/@me"
}

func (EndpointSet) OAuth2Tokens() string {
	return "/oauth2/tokens"
}

func (EndpointSet) OAuth2Token(tokenID string) string {
	return "/oauth2/tokens/" + tokenID
}

func (EndpointSet) OAuth2WhitelistAccept() string {
	return "/oauth2/allowlist/accept"
}

func (EndpointSet) OAuth2DeviceVerify() string {
	return "/oauth2/device/verify"
}

func (EndpointSet) OAuth2DeviceFinish() string {
	return "/oauth2/device/finish"
}

func (EndpointSet) OAuth2AccountLinkingAchievement() string {
	return "/oauth2/account-linking-achievement"
}

func (EndpointSet) MFATOTPEnable() string {
	return "/users/@me/mfa/totp/enable"
}

func (EndpointSet) MFATOTPEnableVerify() string {
	return "/users/@me/mfa/totp/enable/verify"
}

func (EndpointSet) MFATOTPEnableResend() string {
	return "/users/@me/mfa/totp/enable/resend"
}

func (EndpointSet) MFATOTPDisable() string {
	return "/users/@me/mfa/totp/disable"
}

func (EndpointSet) MFASMSEnable() string {
	return "/users/@me/mfa/sms/enable"
}

func (EndpointSet) MFASMSDisable() string {
	return "/users/@me/mfa/sms/disable"
}

func (EndpointSet) MFACodesVerification() string {
	return "/users/@me/mfa/codes-verification"
}

func (EndpointSet) MFASendVerificationKey() string {
	return "/auth/verify/view-backup-codes-challenge"
}

func (EndpointSet) Call(channelID string) string {
	return "/channels/" + channelID + "/call"
}

func (EndpointSet) CallRing(channelID string) string {
	return "/channels/" + channelID + "/call/ring"
}

func (EndpointSet) CallStopRinging(channelID string) string {
	return "/channels/" + channelID + "/call/stop-ringing"
}

func (EndpointSet) DisableEmailNotifications() string {
	return "/users/disable-email-notifications"
}

func (EndpointSet) DisableServerHighlightNotifications() string {
	return "/users/disable-server-highlight-notifications"
}

func (EndpointSet) ChannelWebhooks(channelID string) string {
	return "/channels/" + channelID + "/webhooks"
}

func (EndpointSet) GuildWebhooks(guildID string) string {
	return "/guilds/" + guildID + "/webhooks"
}

func (EndpointSet) Webhook(webhookID string) string {
	return "/webhooks/" + webhookID
}

func (EndpointSet) WebhookIntegration(webhookID, p1 string) string {
	return "/webhooks/" + webhookID + "/" + p1
}

func (EndpointSet) Reactions(channelID, messageID, emoji string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/reactions/" + emoji
}

func (EndpointSet) RemoveReactions(channelID, messageID string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/reactions"
}

func (EndpointSet) RemoveEmojiReactions(channelID, messageID, emoji string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/reactions/" + emoji
}

func (EndpointSet) Reaction(channelID, messageID, emoji, userID string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/reactions/" + emoji + "/" + userID
}

func (EndpointSet) ReactionWithType(channelID, messageID, emoji, userID, reactionType string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/reactions/" + emoji + "/" + reactionType + "/" + userID
}

func (EndpointSet) SearchGuild(guildID string) string {
	return "/guilds/" + guildID + "/messages/search"
}

func (EndpointSet) SearchTabsGuild(guildID string) string {
	return "/guilds/" + guildID + "/messages/search/tabs"
}

func (EndpointSet) SearchTabsDMs() string {
	return "/users/@me/messages/search/tabs"
}

func (EndpointSet) GuildApplications(guildID string) string {
	return "/guilds/" + guildID + "/applications"
}

func (EndpointSet) GuildEmbeddedApplications(guildID string) string {
	return "/guilds/" + guildID + "/embedded-applications"
}

func (EndpointSet) AppliedGuildBoostsForGuild(guildID string) string {
	return "/guilds/" + guildID + "/premium/subscriptions"
}

func (EndpointSet) AppliedGuildBoost(guildID, subscriptionID string) string {
	return "/guilds/" + guildID + "/premium/subscriptions/" + subscriptionID
}

func (EndpointSet) AppliedGuildBoostCooldown() string {
	return "/users/@me/guilds/premium/subscriptions/cooldown"
}

func (EndpointSet) UserAppliedGuildBoosts() string {
	return "/users/@me/guilds/premium/subscriptions"
}

func (EndpointSet) UserGuildBoostSlots() string {
	return "/users/@me/guilds/premium/subscription-slots"
}

func (EndpointSet) UserGuildBoostSlotCancel(subscriptionSlot string) string {
	return "/users/@me/guilds/premium/subscription-slots/" + subscriptionSlot + "/cancel"
}

func (EndpointSet) UserGuildBoostSlotUncancel(subscriptionSlot string) string {
	return "/users/@me/guilds/premium/subscription-slots/" + subscriptionSlot + "/uncancel"
}

func (EndpointSet) GuildPowerups(guildID string) string {
	return "/guilds/" + guildID + "/powerups"
}

func (EndpointSet) GuildPowerupToggle(guildID, skuID string) string {
	return "/guilds/" + guildID + "/skus/" + skuID
}

func (EndpointSet) GuildPowerupUpdate(guildID, entitlementID string) string {
	return "/guilds/" + guildID + "/entitlements/" + entitlementID
}

func (EndpointSet) GameServers(guildID string) string {
	return "/guilds/" + guildID + "/game-servers"
}

func (EndpointSet) GameServerRegions(guildID string) string {
	return "/guilds/" + guildID + "/game-server-regions"
}

func (EndpointSet) GameServerMyRegions() string {
	return "/users/@me/game-server-regions"
}

func (EndpointSet) GameServersMe() string {
	return "/users/@me/game-servers"
}

func (EndpointSet) GameServerMe(gameServer string) string {
	return "/users/@me/game-servers/" + gameServer
}

func (EndpointSet) GameServerMeWake(gameServer string) string {
	return "/users/@me/game-servers/" + gameServer + "/wake"
}

func (EndpointSet) GameServerWake(guildID, gameServer string) string {
	return "/guilds/" + guildID + "/game-servers/" + gameServer + "/wake"
}

func (EndpointSet) SearchChannel(channelID string) string {
	return "/channels/" + channelID + "/messages/search"
}

func (EndpointSet) SearchTabsChannel(channelID string) string {
	return "/channels/" + channelID + "/messages/search/tabs"
}

func (EndpointSet) BillingStripeSetupIntentSecret() string {
	return "/users/@me/billing/stripe/setup-intents"
}

func (EndpointSet) BillingStripeSetupIntentSecretForPaymentElements() string {
	return "/users/@me/billing/stripe/payment-elements/setup-intents"
}

func (EndpointSet) BillingAdyenPaymentMethods() string {
	return "/users/@me/billing/adyen/payment-methods"
}

func (EndpointSet) BillingPaymentSources() string {
	return "/users/@me/billing/payment-sources"
}

func (EndpointSet) BillingPaymentSourcesValidateBillingAddress() string {
	return "/users/@me/billing/payment-sources/validate-billing-address"
}

func (EndpointSet) BillingPaymentSource(paymentSourceID string) string {
	return "/users/@me/billing/payment-sources/" + paymentSourceID
}

func (EndpointSet) BillingWalletInformation(wallet string) string {
	return "/users/@me/billing/wallet/" + wallet + "/information"
}

func (EndpointSet) BillingHistory() string {
	return "/users/@me/billing/history"
}

func (EndpointSet) BillingPayment(paymentID string) string {
	return "/users/@me/billing/payments/" + paymentID
}

func (EndpointSet) BillingPaymentsVoid(paymentID string) string {
	return "/users/@me/billing/payments/" + paymentID + "/void"
}

func (EndpointSet) BillingInvoicePDF() string {
	return "/users/@me/billing/invoice"
}

func (EndpointSet) BillingInvoiceBreakdown() string {
	return "/users/@me/billing/invoice/breakdown"
}

func (EndpointSet) BillingStripePaymentIntents(paymentID string) string {
	return "/users/@me/billing/stripe/payment-intents/payments/" + paymentID
}

func (EndpointSet) BillingStripePaymentIntentsViaID(paymentIntent string) string {
	return "/users/@me/billing/stripe/payment-intents/" + paymentIntent
}

func (EndpointSet) BillingPaypalBillingAgreementTokens() string {
	return "/users/@me/billing/paypal/billing-agreement-tokens"
}

func (EndpointSet) BillingPopupBridge(popupBridge string) string {
	return "/billing/popup-bridge/" + popupBridge
}

func (EndpointSet) BillingPopupBridgeCallback(popupBridge string) string {
	return "/billing/popup-bridge/" + popupBridge + "/callback"
}

func (EndpointSet) BillingPopupBridgeCallbackRedirectPrefix(popupBridge, callback, p2 string) string {
	return "/billing/popup-bridge/" + popupBridge + "/callback/" + callback + "/" + p2
}

func (EndpointSet) BillingSubscriptions() string {
	return "/users/@me/billing/subscriptions"
}

func (EndpointSet) BillingNitroAffinity() string {
	return "/users/@me/billing/nitro-affinity"
}

func (EndpointSet) BillingSubscriptionsPreview() string {
	return "/users/@me/billing/subscriptions/preview"
}

func (EndpointSet) BillingApplyAppleReceipt() string {
	return "/billing/apple/apply-receipt"
}

func (EndpointSet) BillingAppleSubscription(subscriptionID string) string {
	return "/billing/apple/subscriptions/" + subscriptionID
}

func (EndpointSet) BillingGenerateAppleTrialOfferSignature() string {
	return "/users/@me/billing/apple/trial-offer-signature"
}

func (EndpointSet) BillingCreateAppleIapJWTToken() string {
	return "/billing/apple/jwt-token"
}

func (EndpointSet) BillingAcomSubscriptionMigration() string {
	return "/billing/apple/acom-subscriptions/migrate"
}

func (EndpointSet) BillingSubscription(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID
}

func (EndpointSet) BillingSubscriptionPreview(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/preview"
}

func (EndpointSet) BillingSubscriptionInvoice(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/invoices"
}

func (EndpointSet) BillingInvoiceManualPayment(subscriptionID, invoiceID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/invoices/" + invoiceID + "/pay"
}

func (EndpointSet) BillingSubscriptionRewards(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/rewards"
}

func (EndpointSet) BillingSubscriptionPromotionReward(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/promotion-reward"
}

func (EndpointSet) BillingSubscriptionRewardEligibility(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/reward-eligibility"
}

func (EndpointSet) BillingSubscriptionEligibleUsers(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/eligible-users"
}

func (EndpointSet) BillingSubscriptionInvites(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/invites"
}

func (EndpointSet) BillingSubscriptionInvite(subscriptionID, memberID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/members/" + memberID + "/invite"
}

func (EndpointSet) BillingSubscriptionRemoveUser(subscriptionID, memberID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/members/" + memberID
}

func (EndpointSet) BillingSubscriptionMembers(subscriptionID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/members"
}

func (EndpointSet) BillingCountryCode() string {
	return "/users/@me/billing/country-code"
}

func (EndpointSet) BillingPaymentSourceCreationContext() string {
	return "/users/@me/billing/payment-source-creation-context"
}

func (EndpointSet) BillingLocation() string {
	return "/users/@me/billing/location-info"
}

func (EndpointSet) BillingLocalizedPromo() string {
	return "/users/@me/billing/localized-pricing-promo"
}

func (EndpointSet) BillingGiftCardView() string {
	return "/billing/gift-card/view"
}

func (EndpointSet) BillingGiftCardRedeem() string {
	return "/billing/gift-card/redeem"
}

func (EndpointSet) BillingStoreCountry() string {
	return "/billing/store-country"
}

func (EndpointSet) BillingPastDuePaymentInvoice() string {
	return "/billing/past-due-payment/invoice"
}

func (EndpointSet) BillingPastDuePaymentPay() string {
	return "/billing/past-due-payment/pay"
}

func (EndpointSet) BillingPastDuePaymentPaymentIntent() string {
	return "/billing/past-due-payment/payment-intent"
}

func (EndpointSet) BillingPastDuePaymentSetupIntent() string {
	return "/billing/past-due-payment/setup-intent"
}

func (EndpointSet) BillingPastDuePaymentValidateBillingAddress() string {
	return "/billing/past-due-payment/validate-billing-address"
}

func (EndpointSet) BillingPastDuePaymentPaymentSource() string {
	return "/billing/past-due-payment/payment-source"
}

func (EndpointSet) PremiumGroupMembership() string {
	return "/users/@me/premium-group/membership"
}

func (EndpointSet) PremiumGroupInvites() string {
	return "/users/@me/premium-group/invites"
}

func (EndpointSet) PremiumGroupInvite(inviteID string) string {
	return "/users/@me/premium-group/invites/" + inviteID
}

func (EndpointSet) ProgramRewards() string {
	return "/users/@me/program-rewards"
}

func (EndpointSet) VerifyPurchase() string {
	return "/google-play/verify-purchase-token"
}

func (EndpointSet) DowngradeSubscription() string {
	return "/google-play/downgrade-subscription"
}

func (EndpointSet) GooglePlayValidatePurchase() string {
	return "/google-play/validate-purchase"
}

func (EndpointSet) UserAgreements() string {
	return "/users/@me/agreements"
}

func (EndpointSet) Handoff() string {
	return "/auth/handoff"
}

func (EndpointSet) HandoffExchange() string {
	return "/auth/handoff/exchange"
}

func (EndpointSet) Library() string {
	return "/users/@me/library"
}

func (EndpointSet) LibraryApplicationBranch(library, p1 string) string {
	return "/users/@me/library/" + library + "/" + p1
}

func (EndpointSet) LibraryApplicationDelete(library string) string {
	return "/users/@me/library/" + library
}

func (EndpointSet) AuthLocationMetadata() string {
	return "/auth/location-metadata"
}

func (EndpointSet) UserHarvest() string {
	return "/users/@me/harvest"
}

func (EndpointSet) ApplicationLiveBuild(applicationID, branche string) string {
	return "/applications/" + applicationID + "/branches/" + branche + "/builds/live"
}

func (EndpointSet) ApplicationBuildSize(applicationID, branche, buildID string) string {
	return "/applications/" + applicationID + "/branches/" + branche + "/builds/" + buildID + "/size"
}

func (EndpointSet) ApplicationBranches() string {
	return "/branches"
}

func (EndpointSet) ApplicationPublic(applicationID string) string {
	return "/applications/" + applicationID + "/public"
}

func (EndpointSet) ApplicationsPublic() string {
	return "/applications/public"
}

func (EndpointSet) ApplicationsTrending() string {
	return "/applications/trending/global"
}

func (EndpointSet) ApplicationBranchList(applicationID string) string {
	return "/applications/" + applicationID + "/branches"
}

func (EndpointSet) LibraryApplicationInstalled(library, p1 string) string {
	return "/users/@me/library/" + library + "/" + p1 + "/installed"
}

func (EndpointSet) StorefrontPremiumButton(premiumButton string) string {
	return "/applications/storefront/interactions/premium-button/" + premiumButton
}

func (EndpointSet) StorefrontCollectionsWithProducts() string {
	return "/storefront/collections"
}

func (EndpointSet) StorefrontCollectionsForApplication() string {
	return "/storefront/collections/applications"
}

func (EndpointSet) StorefrontCollectionWithProducts(collection string) string {
	return "/storefront/collections/" + collection
}

func (EndpointSet) StorefrontProductsWithSKUs() string {
	return "/storefront/products"
}

func (EndpointSet) StorefrontProductsBySKUIDs() string {
	return "/storefront/products/skus"
}

func (EndpointSet) StorefrontProductBySKUID(skuID string) string {
	return "/storefront/products/sku/" + skuID
}

func (EndpointSet) StorefrontPromotions() string {
	return "/storefront/promotions"
}

func (EndpointSet) StorefrontPromotionClaim(promotionID string) string {
	return "/storefront/promotions/" + promotionID + "/claim"
}

func (EndpointSet) StorefrontPrices() string {
	return "/storefront/pricing"
}

func (EndpointSet) StoreDirectoryLayout(directoryLayout string) string {
	return "/store/directory-layouts/" + directoryLayout
}

func (EndpointSet) StoreDirectory(directory string) string {
	return "/store/directory/" + directory
}

func (EndpointSet) StoreEmailResendPaymentVerification() string {
	return "/store/email/resend-payment-verification"
}

func (EndpointSet) StorePublishedListingsApplications() string {
	return "/store/published-listings/applications"
}

func (EndpointSet) StorePublishedListingsApplication(applicationID string) string {
	return "/store/published-listings/applications/" + applicationID
}

func (EndpointSet) StorePublishedListingsSKUs() string {
	return "/store/published-listings/skus"
}

func (EndpointSet) StorePublishedListingsSKU(skuID string) string {
	return "/store/published-listings/skus/" + skuID
}

func (EndpointSet) StorePublishedListingsSKUJoinGuild(skuID string) string {
	return "/store/published-listings/skus/" + skuID + "/guild/join"
}

func (EndpointSet) StorePublishedListingsSubscriptionPlans(skuID string) string {
	return "/store/published-listings/skus/" + skuID + "/subscription-plans"
}

func (EndpointSet) StoreSKU(skuID string) string {
	return "/store/skus/" + skuID
}

func (EndpointSet) StoreSKUPublic(skuID string) string {
	return "/store/skus/" + skuID + "/public"
}

func (EndpointSet) StoreSKUPurchase(skuID string) string {
	return "/store/skus/" + skuID + "/purchase"
}

func (EndpointSet) StoreListing(listingID string) string {
	return "/store/listings/" + listingID
}

func (EndpointSet) StoreListingsSKU(skuID string) string {
	return "/store/skus/" + skuID + "/listings"
}

func (EndpointSet) SocialLayerApplicationStorefront(guildID string) string {
	return "/partner-sdk/guilds/" + guildID + "/application-storefront"
}

func (EndpointSet) SocialLayerStorefrontByApplicationID(applicationID string) string {
	return "/partner-sdk/applications/" + applicationID + "/application-storefront"
}

func (EndpointSet) SocialLayerStorefrontsAll(applicationID string) string {
	return "/partner-sdk/applications/" + applicationID + "/storefronts/preview"
}

func (EndpointSet) SocialLayerStorefrontByID(applicationID, storefront string) string {
	return "/partner-sdk/applications/" + applicationID + "/storefront/" + storefront + "/preview"
}

func (EndpointSet) SocialLayerApplicationStorefrontSKUByApplicationID(applicationID, skuID string) string {
	return "/partner-sdk/applications/" + applicationID + "/storefront/skus/" + skuID
}

func (EndpointSet) SocialLayerApplicationStorefrontSKU(guildID, skuID string) string {
	return "/partner-sdk/guilds/" + guildID + "/application-storefront/skus/" + skuID
}

func (EndpointSet) SocialLayerApplicationStorefrontSKUEligibility(applicationID, skuID string) string {
	return "/partner-sdk/applications/" + applicationID + "/storefront/skus/" + skuID + "/eligibility"
}

func (EndpointSet) SocialLayerStorefrontAnnouncement(guildID string) string {
	return "/partner-sdk/guilds/" + guildID + "/application-storefront/announcement"
}

func (EndpointSet) SocialLayerStorefrontConfig() string {
	return "/partner-sdk/storefront-config"
}

func (EndpointSet) SocialLayerStorefrontLaunchAnnouncement() string {
	return "/partner-sdk/storefront-launch-announcement"
}

func (EndpointSet) OrderGet(order string) string {
	return "/billing/orders/" + order
}

func (EndpointSet) OrderCreate() string {
	return "/billing/orders"
}

func (EndpointSet) OrderList() string {
	return "/billing/orders"
}

func (EndpointSet) OrderPatchLineItem(order, lineItemID string) string {
	return "/billing/orders/" + order + "/line-items/" + lineItemID
}

func (EndpointSet) OrderUpdate(order string) string {
	return "/billing/orders/" + order
}

func (EndpointSet) OrderSign(order string) string {
	return "/billing/orders/" + order + "/sign"
}

func (EndpointSet) OrderCancelSigning(order string) string {
	return "/billing/orders/" + order + "/cancel-signing"
}

func (EndpointSet) OrderDiscard(order string) string {
	return "/billing/orders/" + order + "/discard"
}

func (EndpointSet) OrderEntitlements(order string) string {
	return "/billing/orders/" + order + "/entitlements"
}

func (EndpointSet) DebugTemporalInfraProofOfConcept() string {
	return "/debug/temporal/infra-proof-of-concept"
}

func (EndpointSet) ApplicationSKUs(applicationID string) string {
	return "/applications/" + applicationID + "/skus"
}

func (EndpointSet) ApplicationManagedActivityLink(applicationID, managedLink string) string {
	return "/applications/" + applicationID + "/managed-links/" + managedLink
}

func (EndpointSet) ApplicationQuickActivityLink(applicationID, quickLink string) string {
	return "/applications/" + applicationID + "/quick-links/" + quickLink
}

func (EndpointSet) StoreEula(eula string) string {
	return "/store/eulas/" + eula
}

func (EndpointSet) EntitlementsForApplication(applicationID string) string {
	return "/users/@me/applications/" + applicationID + "/entitlements"
}

func (EndpointSet) EntitlementsForUser() string {
	return "/users/@me/entitlements"
}

func (EndpointSet) UserMeaningfullyOnline() string {
	return "/users/@me/meaningfully-online"
}

func (EndpointSet) EntitlementTicket(applicationID string) string {
	return "/users/@me/applications/" + applicationID + "/entitlement-ticket"
}

func (EndpointSet) ApplicationTicket(applicationID string) string {
	return "/users/@me/applications/" + applicationID + "/ticket"
}

func (EndpointSet) EntitlementsGiftable() string {
	return "/users/@me/entitlements/gifts"
}

func (EndpointSet) StoreAsset(applicationID, asset, ext string) string {
	return "/store/applications/" + applicationID + "/assets/" + asset + "." + ext
}

func (EndpointSet) ApplicationAsset(applicationID, appAsset, ext string) string {
	return "/applications/" + applicationID + "/app-assets/" + appAsset + "." + ext
}

func (EndpointSet) ApplicationStorage(applicationID, branche string) string {
	return "/applications/" + applicationID + "/branches/" + branche + "/storage"
}

func (EndpointSet) ApplicationDisclosures(applicationID string) string {
	return "/applications/" + applicationID + "/disclosures"
}

func (EndpointSet) GIFsSearch() string {
	return "/gifs/search"
}

func (EndpointSet) GIFsTrending() string {
	return "/gifs/trending"
}

func (EndpointSet) GIFsTrendingGIFs() string {
	return "/gifs/trending-gifs"
}

func (EndpointSet) GIFsSelect() string {
	return "/gifs/select"
}

func (EndpointSet) GIFsSuggest() string {
	return "/gifs/suggest"
}

func (EndpointSet) GIFsTrendingSearch() string {
	return "/gifs/trending-search"
}

func (EndpointSet) GiftCodeResolve(giftCode string) string {
	return "/entitlements/gift-codes/" + giftCode
}

func (EndpointSet) GiftCodeRedeem(giftCode string) string {
	return "/entitlements/gift-codes/" + giftCode + "/redeem"
}

func (EndpointSet) PartnerPromotions(partnerPromotionID string) string {
	return "/entitlements/partner-promotions/" + partnerPromotionID
}

func (EndpointSet) UserGiftCodeCreate() string {
	return "/users/@me/entitlements/gift-codes"
}

func (EndpointSet) UserGiftCodeDeliveries() string {
	return "/users/@me/gift-code-deliveries"
}

func (EndpointSet) UserGiftCodeRevoke(giftCode string) string {
	return "/users/@me/entitlements/gift-codes/" + giftCode
}

func (EndpointSet) UserGiftCodes() string {
	return "/users/@me/entitlements/gift-codes"
}

func (EndpointSet) GiftIntentsDismiss() string {
	return "/users/@me/gift-intents/dismiss"
}

func (EndpointSet) UserTrialOffer() string {
	return "/users/@me/billing/user-trial-offer"
}

func (EndpointSet) UserTrialOfferAcknowledged(userTrialOfferID string) string {
	return "/users/@me/billing/user-trial-offer/" + userTrialOfferID + "/ack"
}

func (EndpointSet) UserOffer() string {
	return "/users/@me/billing/user-offer"
}

func (EndpointSet) UserOfferAcknowledged() string {
	return "/users/@me/billing/user-offer/ack"
}

func (EndpointSet) ChurnUserOffer() string {
	return "/users/@me/billing/churn-user-offer"
}

func (EndpointSet) UserOfferRedeem() string {
	return "/users/@me/billing/user-offer/redeem"
}

func (EndpointSet) ReactivationOfferRedeem(subscriptionID, reactivationOfferID string) string {
	return "/users/@me/billing/subscriptions/" + subscriptionID + "/reactivation-offers/" + reactivationOfferID + "/redeem"
}

func (EndpointSet) UserOfferTrigger() string {
	return "/users/@me/billing/user-offer/trigger"
}

func (EndpointSet) UserPerksDemos() string {
	return "/users/@me/perks-demos"
}

func (EndpointSet) UserPerksDemosActivate(activatePerkDemo string) string {
	return "/users/@me/activate-perk-demo/" + activatePerkDemo
}

func (EndpointSet) PartnerPerk(partnerPerk string) string {
	return "/users/@me/partner-perks/" + partnerPerk
}

func (EndpointSet) PartnerPerkActivationStatus(partnerPerk string) string {
	return "/users/@me/partner-perks/" + partnerPerk + "/activation-status"
}

func (EndpointSet) GuildDiscovery() string {
	return "/discoverable-guilds"
}

func (EndpointSet) MobileGameCommunities() string {
	return "/discoverable-guilds/mobile-game-communities"
}

func (EndpointSet) GuildDiscoverySearch() string {
	return "/discoverable-guilds/search"
}

func (EndpointSet) GuildDiscoveryCategories() string {
	return "/discovery/categories"
}

func (EndpointSet) GuildWebPage(server string) string {
	return "/index/servers/" + server
}

func (EndpointSet) GuildDiscoveryMetadata(guildID string) string {
	return "/guilds/" + guildID + "/discovery-metadata"
}

func (EndpointSet) GuildDiscoveryUpdateCategory(guildID, discoveryCategory string) string {
	return "/guilds/" + guildID + "/discovery-categories/" + discoveryCategory
}

func (EndpointSet) StreamPreview(streamID string) string {
	return "/streams/" + streamID + "/preview"
}

func (EndpointSet) StreamNotify(streamID string) string {
	return "/streams/" + streamID + "/notify"
}

func (EndpointSet) Stream(streamID string) string {
	return "/streams/" + streamID + "/stream"
}

func (EndpointSet) GuildPreview(guildID string) string {
	return "/guilds/" + guildID + "/preview"
}

func (EndpointSet) UserAffinities() string {
	return "/users/@me/affinities/users"
}

func (EndpointSet) UserAffinitiesV2() string {
	return "/users/@me/affinities/v2/users"
}

func (EndpointSet) GuildAffinities() string {
	return "/users/@me/affinities/guilds"
}

func (EndpointSet) ChannelAffinities() string {
	return "/users/@me/affinities/channels"
}

func (EndpointSet) ChannelAffinitiesV2() string {
	return "/users/@me/affinities/v2/channels"
}

func (EndpointSet) PartnersConnections() string {
	return "/partners/connections"
}

func (EndpointSet) PartnersApply() string {
	return "/partners/apply"
}

func (EndpointSet) StickerPack(stickerPackID string) string {
	return "/sticker-packs/" + stickerPackID
}

func (EndpointSet) StoreDirectoryLayoutStickerPacks(directoryV2 string) string {
	return "/sticker-packs/directory-v2/" + directoryV2
}

func (EndpointSet) StickerAsset(stickerID, ext string) string {
	return "/stickers/" + stickerID + "." + ext
}

func (EndpointSet) Sticker(stickerID string) string {
	return "/stickers/" + stickerID
}

func (EndpointSet) StickerPacks() string {
	return "/sticker-packs"
}

func (EndpointSet) GuildStickerPacks(guildID string) string {
	return "/guilds/" + guildID + "/stickers"
}

func (EndpointSet) GuildSticker(guildID, stickerID string) string {
	return "/guilds/" + guildID + "/stickers/" + stickerID
}

func (EndpointSet) StickerGuildData(stickerID string) string {
	return "/stickers/" + stickerID + "/guild"
}

func (EndpointSet) Interactions() string {
	return "/interactions"
}

func (EndpointSet) MessageInteractionData(channelID, messageID string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/interaction-data"
}

func (EndpointSet) ActivityShelf() string {
	return "/activities/shelf"
}

func (EndpointSet) ActivityTraceGrant() string {
	return "/activities/trace-grant"
}

func (EndpointSet) ActivityChannelLaunch(activityID, p1 string) string {
	return "/activities/" + activityID + "/" + p1
}

func (EndpointSet) ActivityJoinInstance(applicationID, activityInstance string) string {
	return "/activities/applications/" + applicationID + "/activity-instances/" + activityInstance + "/join"
}

func (EndpointSet) ActivityTestMode(activityID string) string {
	return "/activities/" + activityID + "/test-mode"
}

func (EndpointSet) ActivityLeave(applicationID, activityID, instance string) string {
	return "/applications/" + applicationID + "/activities/" + activityID + "/instances/" + instance + "/leave"
}

func (EndpointSet) ActivitiesTrustedLinks(applicationID string) string {
	return "/applications/" + applicationID + "/trusted-links/check"
}

func (EndpointSet) ApplicationUploadAttachment(applicationID string) string {
	return "/applications/" + applicationID + "/attachment"
}

func (EndpointSet) ApplicationProxyTicket(applicationID string) string {
	return "/applications/" + applicationID + "/proxy-tickets"
}

func (EndpointSet) ChannelThreads(channelID string) string {
	return "/channels/" + channelID + "/threads"
}

func (EndpointSet) ChannelMessageThreads(channelID, messageID string) string {
	return "/channels/" + channelID + "/messages/" + messageID + "/threads"
}

func (EndpointSet) ChannelLinkedLobby(channelID string) string {
	return "/channels/" + channelID + "/linked-lobby"
}

func (EndpointSet) ApplicationBotGuildCommandPermissions(applicationID, guildID, commandID string) string {
	return "/applications/" + applicationID + "/guilds/" + guildID + "/commands/" + commandID + "/permissions"
}

func (EndpointSet) UpdateVoiceState(guildID, voiceState string) string {
	if voiceState == "" {
		voiceState = "@me"
	}
	return "/guilds/" + guildID + "/voice-states/" + voiceState
}

func (EndpointSet) GetReportMenu(menu string) string {
	return "/reporting/menu/" + menu
}

func (EndpointSet) GetUnauthenticatedReportMenu(menu string) string {
	return "/reporting/unauthenticated/menu/" + menu
}

func (EndpointSet) SubmitReportMenu(reporting string) string {
	return "/reporting/" + reporting
}

func (EndpointSet) SubmitUnauthenticatedReportMenu(unauthenticated string) string {
	return "/reporting/unauthenticated/" + unauthenticated
}

func (EndpointSet) SendUnauthenticatedReportPincode(unauthenticated string) string {
	return "/reporting/unauthenticated/" + unauthenticated + "/code"
}

func (EndpointSet) VerifyUnauthenticatedReport(unauthenticated string) string {
	return "/reporting/unauthenticated/" + unauthenticated + "/verify"
}

func (EndpointSet) SubmitModeratorMessageReport(channelID, p1 string) string {
	return "/channels/" + channelID + "/" + p1 + "/mod-report"
}

func (EndpointSet) ModeratorReportClose(modReportID string) string {
	return "/mod-report/" + modReportID + "/close"
}

func (EndpointSet) ReportToModReopen(modReportID string) string {
	return "/mod-report/" + modReportID + "/reopen"
}

func (EndpointSet) DSAExperimentUnauthenticated() string {
	return "/reporting/unauthenticated/experiment"
}

func (EndpointSet) DSACapabilities() string {
	return "/reporting/unauthenticated/capabilities"
}

func (EndpointSet) SubmitReportSecondLook() string {
	return "/reporting/review"
}

func (EndpointSet) StageInstances() string {
	return "/stage-instances"
}

func (EndpointSet) StageInstancesExtra() string {
	return "/stage-instances/extra"
}

func (EndpointSet) StageInstance(stageInstance string) string {
	return "/stage-instances/" + stageInstance
}

func (EndpointSet) UserSurvey() string {
	return "/users/@me/survey"
}

func (EndpointSet) EmbeddedSurvey(embeddedSurvey string) string {
	return "/users/@me/embedded-survey/" + embeddedSurvey
}

func (EndpointSet) EmbeddedSurveyResponse(embeddedSurvey string) string {
	return "/users/@me/embedded-surveys/" + embeddedSurvey + "/responses"
}

func (EndpointSet) EmbeddedSurveyAction() string {
	return "/users/@me/embedded-survey/action"
}

func (EndpointSet) UserSurveySeen(survey string) string {
	return "/users/@me/survey/" + survey + "/seen"
}

func (EndpointSet) SurveySession(survey string) string {
	return "/surveys/" + survey + "/session"
}

func (EndpointSet) SurveySessionSubmit(survey string) string {
	return "/surveys/" + survey + "/session/submit"
}

func (EndpointSet) GuildEvents() string {
	return "/guild-events"
}

func (EndpointSet) GuildEvent(guildID, scheduledEventID string) string {
	return "/guilds/" + guildID + "/scheduled-events/" + scheduledEventID
}

func (EndpointSet) GuildEventImage(guildEventID, image, ext string) string {
	return "/guild-events/" + guildEventID + "/images/" + image + "." + ext
}

func (EndpointSet) GuildEventsForGuild(guildID string) string {
	return "/guilds/" + guildID + "/scheduled-events"
}

func (EndpointSet) GuildEventUserCounts(guildID, scheduledEventID string) string {
	return "/guilds/" + guildID + "/scheduled-events/" + scheduledEventID + "/users/counts"
}

func (EndpointSet) GuildEventUsers(guildID, eventID, exceptionID string) string {
	p := "/guilds/" + guildID + "/scheduled-events/" + eventID
	if exceptionID != "" {
		p += "/" + exceptionID
	}
	return p + "/users"
}

func (EndpointSet) UserGuildEvent(guildID, eventID, exceptionID string) string {
	p := "/guilds/" + guildID + "/scheduled-events/" + eventID
	if exceptionID != "" {
		p += "/" + exceptionID
	}
	return p + "/users/@me"
}

func (EndpointSet) UserGuildEvents() string {
	return "/users/@me/scheduled-events"
}

func (EndpointSet) GuildEventExceptions(guildID, scheduledEventID string) string {
	return "/guilds/" + guildID + "/scheduled-events/" + scheduledEventID + "/exceptions"
}

func (EndpointSet) GuildEventException(guildID, scheduledEventID, exceptionID string) string {
	return "/guilds/" + guildID + "/scheduled-events/" + scheduledEventID + "/exceptions/" + exceptionID
}

func (EndpointSet) MemberSafetySupplemental(guildID string) string {
	return "/guilds/" + guildID + "/members/supplemental"
}

func (EndpointSet) GuildMemberSearch(guildID string) string {
	return "/guilds/" + guildID + "/members-search"
}

func (EndpointSet) GuildAutomodRules(guildID string) string {
	return "/guilds/" + guildID + "/auto-moderation/rules"
}

func (EndpointSet) GuildAutomodRule(guildID, rule string) string {
	return "/guilds/" + guildID + "/auto-moderation/rules/" + rule
}

func (EndpointSet) GuildAutomodValidateRule(guildID string) string {
	return "/guilds/" + guildID + "/auto-moderation/rules/validate"
}

func (EndpointSet) GuildAutomodClearMentionRaid(guildID string) string {
	return "/guilds/" + guildID + "/auto-moderation/clear-mention-raid"
}

func (EndpointSet) GuildAutomodAlertAction(guildID string) string {
	return "/guilds/" + guildID + "/auto-moderation/alert-action"
}

func (EndpointSet) GuildIncidentActions(guildID string) string {
	return "/guilds/" + guildID + "/incident-actions"
}

func (EndpointSet) GuildIncidentReportFalseAlarm(guildID string) string {
	return "/guilds/" + guildID + "/auto-moderation/false-alarm"
}

func (EndpointSet) GuildIncidentReportRaid(guildID string) string {
	return "/guilds/" + guildID + "/auto-moderation/report-raid"
}

func (EndpointSet) DirectoryChannelEntries(channelID string) string {
	return "/channels/" + channelID + "/directory-entries"
}

func (EndpointSet) DirectoryChannelEntry(channelID, directoryEntry string) string {
	return "/channels/" + channelID + "/directory-entry/" + directoryEntry
}

func (EndpointSet) DirectoryEntriesSearch(channelID string) string {
	return "/channels/" + channelID + "/directory-entries/search"
}

func (EndpointSet) DirectoryChannelCategoryCounts(channelID string) string {
	return "/channels/" + channelID + "/directory-entries/counts"
}

func (EndpointSet) DirectoryChannelListByID(channelID string) string {
	return "/channels/" + channelID + "/directory-entries/list"
}

func (EndpointSet) DirectoryEntriesBroadcastInfo(guildID string) string {
	return "/guilds/" + guildID + "/directory-entries/broadcast"
}

func (EndpointSet) PriceTiers() string {
	return "/store/price-tiers"
}

func (EndpointSet) Teams() string {
	return "/teams"
}

func (EndpointSet) Applications() string {
	return "/applications"
}

func (EndpointSet) ApplicationsWithAssets() string {
	return "/applications-with-assets"
}

func (EndpointSet) ApplicationOwnerTransfer(applicationID string) string {
	return "/applications/" + applicationID + "/transfer"
}

func (EndpointSet) HubWaitlistSignup() string {
	return "/hub-waitlist/signup"
}

func (EndpointSet) HubEmailVerify() string {
	return "/guilds/automations/email-domain-lookup/verify"
}

func (EndpointSet) HubEmailVerifyCode() string {
	return "/guilds/automations/email-domain-lookup/verify-code"
}

func (EndpointSet) Promotions() string {
	return "/promotions"
}

func (EndpointSet) ClaimedOutboundPromotionCodes() string {
	return "/users/@me/outbound-promotions/codes"
}

func (EndpointSet) ClaimOutboundPromotionCode(outboundPromotionID string) string {
	return "/outbound-promotions/" + outboundPromotionID + "/claim"
}

func (EndpointSet) HubEmailVerifySend() string {
	return "/guilds/automations/email-domain-lookup"
}

func (EndpointSet) GuildProductCreateAttachmentUpload(guildID string) string {
	return "/guilds/" + guildID + "/products/attachments"
}

func (EndpointSet) GuildRoleSubscriptionsSettings(guildID string) string {
	return "/guilds/" + guildID + "/role-subscriptions/settings"
}

func (EndpointSet) GuildRoleSubscriptionGroupListings(guildID, groupListingID string) string {
	p := "/guilds/" + guildID + "/role-subscriptions/group-listings"
	if groupListingID != "" {
		p += "/" + groupListingID
	}
	return p
}

func (EndpointSet) GuildRoleSubscriptionListings(guildID, groupListingID, subscriptionListingID string) string {
	p := "/guilds/" + guildID + "/role-subscriptions/group-listings/" + groupListingID + "/subscription-listings"
	if subscriptionListingID != "" {
		p += "/" + subscriptionListingID
	}
	return p
}

func (EndpointSet) GuildRoleSubscriptionGroupListingArchive(guildID, groupListingID, subscriptionListingID string) string {
	return "/guilds/" + guildID + "/role-subscriptions/group-listings/" + groupListingID + "/subscription-listings/" + subscriptionListingID + "/archive"
}

func (EndpointSet) GuildRoleSubscriptionTrials(guildID string) string {
	return "/guilds/" + guildID + "/role-subscriptions/trials"
}

func (EndpointSet) GuildRoleSubscriptionListingTrial(guildID, subscriptionListingID string) string {
	return "/guilds/" + guildID + "/role-subscriptions/subscription-listings/" + subscriptionListingID + "/trial"
}

func (EndpointSet) GuildRoleSubscriptionListingTemplates(guildID string) string {
	return "/guilds/" + guildID + "/role-subscriptions/templates"
}

func (EndpointSet) CreatorMonetizationEnableRequests(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/enable-requests"
}

func (EndpointSet) CreatorMonetizationEligibility(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/requirements"
}

func (EndpointSet) CreatorMonetizationAcceptTerms(guildID, enableRequestID string) string {
	return "/guilds/" + guildID + "/creator-monetization/enable-requests/" + enableRequestID + "/accept-terms"
}

func (EndpointSet) CreatorMonetizationAcceptTermsV2(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/accept-terms"
}

func (EndpointSet) CreatorMonetizationRestrictions(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/restrictions"
}

func (EndpointSet) GuildRoleSubscriptionTrialEligibility(guildID, subscriptionListingID, trial string) string {
	return "/guilds/" + guildID + "/role-subscriptions/subscription-listings/" + subscriptionListingID + "/trial/" + trial + "/eligibility"
}

func (EndpointSet) CreatorMonetizationMarketingOnboarding(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/marketing/onboarding"
}

func (EndpointSet) CreatorMonetizationOwnershipTransferOnboard(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/ownership-transfer/onboarding"
}

func (EndpointSet) CreatorMonetizationAcceptNewTerms(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/accept-new-terms"
}

func (EndpointSet) CreatorMonetizationAcceptNewTermsDemonetized(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/accept-new-terms-demonetized"
}

func (EndpointSet) CreatorMonetizationRemoveMonetization(guildID string) string {
	return "/guilds/" + guildID + "/creator-monetization/remove-monetization"
}

func (EndpointSet) SubscriptionPlanGroupListing(subscriptionPlanID string) string {
	return "/subscription-plans/" + subscriptionPlanID + "/subscription-group-listing"
}

func (EndpointSet) SubscriptionPlanGuildRoleGroupListing(subscriptionPlanID string) string {
	return "/subscription-plans/" + subscriptionPlanID + "/guild-role-subscription-group-listing"
}

func (EndpointSet) MediaPostReshareGetPreview(channelID string) string {
	return "/channels/" + channelID + "/media-post-preview"
}

func (EndpointSet) UnfurlEmbedURLs() string {
	return "/unfurler/embed-urls"
}

func (EndpointSet) BugReports() string {
	return "/private/bug-reports"
}

func (EndpointSet) ClipFeedback() string {
	return "/private/clip-feedback"
}

func (EndpointSet) ClipsModuleAssets() string {
	return "/clips/module-assets"
}

func (EndpointSet) ClipsAutoclipsGameCapabilities(gameCapability string) string {
	return "/clips/autoclips/game-capabilities/" + gameCapability
}

func (EndpointSet) PaymentPayoutGroups(applicationID string) string {
	return "/applications/" + applicationID + "/payment-payout-groups"
}

func (EndpointSet) GuildProducts(guildID string) string {
	return "/guilds/" + guildID + "/products"
}

func (EndpointSet) GuildProductListings(guildID, listingID string) string {
	p := "/guilds/" + guildID + "/products/listings"
	if listingID != "" {
		p += "/" + listingID
	}
	return p
}

func (EndpointSet) GuildProductAttachmentDownload(guildID, listingID, attachmentID string) string {
	return "/guilds/" + guildID + "/products/listings/" + listingID + "/attachments/" + attachmentID + "/download"
}

func (EndpointSet) GuildProfile(guildID string) string {
	return "/guilds/" + guildID + "/profile"
}

func (EndpointSet) GuildProfileVisibility(guildID string) string {
	return "/guilds/" + guildID + "/profile/visibility"
}

func (EndpointSet) GuildTheme(guildID string) string {
	return "/guilds/" + guildID + "/theme"
}

func (EndpointSet) UserSetGuildIdentity() string {
	return "/users/@me/clan"
}

func (EndpointSet) TenorAssetPath() string {
	return "/tenor"
}

func (EndpointSet) GiphyAssetPath() string {
	return "/giphy"
}

func (EndpointSet) KlipyAssetPath() string {
	return "/klipy"
}

func (EndpointSet) EmailSettings() string {
	return "/users/@me/email-settings"
}

func (EndpointSet) AccountNotificationSettings() string {
	return "/users/@me/notification-settings"
}

func (EndpointSet) AccountNotificationDeclarativeSettings() string {
	return "/users/@me/notification-settings/declarative"
}

func (EndpointSet) VideoFilterAssets() string {
	return "/users/@me/video-filters/assets"
}

func (EndpointSet) VideoFilterAsset(asset string) string {
	return "/users/@me/video-filters/assets/" + asset
}

func (EndpointSet) VideoFilterAssetLastUsed(asset string) string {
	return "/users/@me/video-filters/assets/" + asset + "/last-used"
}

func (EndpointSet) VideoFilterAssetStorage(userID, videoFilterAsset, p2, ext string) string {
	return "/users/" + userID + "/video-filter-assets/" + videoFilterAsset + "/" + p2 + "." + ext
}

func (EndpointSet) GuildSoundboardSounds(guildID string) string {
	return "/guilds/" + guildID + "/soundboard-sounds"
}

func (EndpointSet) GuildSoundboardSound(guildID, soundboardSoundID string) string {
	return "/guilds/" + guildID + "/soundboard-sounds/" + soundboardSoundID
}

func (EndpointSet) TopSoundboardSoundsForGuild(guildID string) string {
	return "/guilds/" + guildID + "/top-soundboard-sounds"
}

func (EndpointSet) SoundboardSound(soundboardSoundID string) string {
	return "/soundboard-sounds/" + soundboardSoundID
}

func (EndpointSet) SoundboardSoundGuildData(soundboardSoundID, guildID string) string {
	return "/soundboard-sounds/" + soundboardSoundID + "/guild/" + guildID
}

func (EndpointSet) SoundboardSoundsCatalog() string {
	return "/soundboard-sounds/catalog"
}

func (EndpointSet) SendSoundboardSound(channelID string) string {
	return "/channels/" + channelID + "/send-soundboard-sound"
}

func (EndpointSet) SendSoundboardEcho(channelID string) string {
	return "/channels/" + channelID + "/send-soundboard-echo"
}

func (EndpointSet) SendClipsRemoteTrigger(channelID string) string {
	return "/channels/" + channelID + "/clips-remote-trigger"
}

func (EndpointSet) ApplicationCommandsSearch(channelID string) string {
	return "/channels/" + channelID + "/application-commands/search"
}

func (EndpointSet) ApplicationCommandIndexChannel(channelID string) string {
	return "/channels/" + channelID + "/application-command-index"
}

func (EndpointSet) ApplicationCommandIndexGuild(guildID string) string {
	return "/guilds/" + guildID + "/application-command-index"
}

func (EndpointSet) ApplicationCommandIndexUser() string {
	return "/users/@me/application-command-index"
}

func (EndpointSet) ApplicationCommandIndexApplication(applicationID string) string {
	return "/applications/" + applicationID + "/application-command-index"
}

func (EndpointSet) GuildCommandsForApplication(guildID, applicationCommandID string) string {
	return "/guilds/" + guildID + "/application-commands/" + applicationCommandID
}

func (EndpointSet) ApplicationDirectoryApplication(applicationID string) string {
	return "/application-directory-static/applications/" + applicationID
}

func (EndpointSet) ApplicationDirectoryEmbedApplication(applicationID string) string {
	return "/application-directory/applications/" + applicationID + "/embed"
}

func (EndpointSet) ApplicationDirectoryCategories() string {
	return "/application-directory-static/categories"
}

func (EndpointSet) ApplicationDirectorySimilar(applicationID string) string {
	return "/application-directory-static/applications/" + applicationID + "/similar"
}

func (EndpointSet) ApplicationDirectorySearch() string {
	return "/application-directory-static/search"
}

func (EndpointSet) ApplicationDirectoryCollections() string {
	return "/application-directory-static/collections"
}

func (EndpointSet) ApplicationDirectoryCollectionItemImage(collectionItemID, p1, ext string) string {
	return "/application-directory/collection-items/" + collectionItemID + "/" + p1 + "." + ext
}

func (EndpointSet) GuildFeed(guildID string) string {
	return "/guilds/" + guildID + "/guild-feed"
}

func (EndpointSet) UserEmail() string {
	return "/users/@me/email"
}

func (EndpointSet) UserEmailVerifyCode() string {
	return "/users/@me/email/verify-code"
}

func (EndpointSet) PremiumUsage() string {
	return "/users/@me/premium-usage"
}

func (EndpointSet) ActiveChannels(guildID string) string {
	return "/guilds/" + guildID + "/active-channels"
}

func (EndpointSet) NotifCenterItems(itemID string) string {
	p := "/users/@me/notification-center/items"
	if itemID != "" {
		p += "/" + itemID
	}
	return p
}

func (EndpointSet) NotifCenterItemsAck(itemID string) string {
	return "/users/@me/notification-center/items/" + itemID + "/ack"
}

func (EndpointSet) NotifCenterItemsBulkAck() string {
	return "/users/@me/notification-center/items/bulk-ack"
}

func (EndpointSet) NotificationSnapshots() string {
	return "/users/@me/notification-settings/snapshots"
}

func (EndpointSet) NotificationSnapshot(snapshot string) string {
	return "/users/@me/notification-settings/snapshots/" + snapshot
}

func (EndpointSet) RestoreNotificationSnapshot(snapshot string) string {
	return "/users/@me/notification-settings/snapshots/" + snapshot + "/restore-guilds"
}

func (EndpointSet) GuildAdminServerEligibility(guildID string) string {
	return "/guilds/" + guildID + "/admin-server-eligibility"
}

func (EndpointSet) JoinAdminServer(guildID string) string {
	return "/guilds/" + guildID + "/join-admin-server"
}

func (EndpointSet) AuthSessions() string {
	return "/auth/sessions"
}

func (EndpointSet) AuthSessionNotificationsDebug() string {
	return "/auth/sessions/debug/notifications"
}

func (EndpointSet) AuthSessionsLogout() string {
	return "/auth/sessions/logout"
}

func (EndpointSet) CustomCallSounds(channelID string) string {
	return "/channels/" + channelID + "/custom-call-sounds"
}

func (EndpointSet) VoiceChannelEffects(channelID string) string {
	return "/channels/" + channelID + "/voice-channel-effects"
}

func (EndpointSet) ApplicationSubscriptionGroupListing(applicationID, subscriptionGroupListingID string) string {
	return "/applications/" + applicationID + "/subscription-group-listings/" + subscriptionGroupListingID
}

func (EndpointSet) GuildEntitlements(guildID string) string {
	return "/guilds/" + guildID + "/entitlements"
}

func (EndpointSet) GuildRoleConnectionsConfiguration(guildID, roleID string) string {
	return "/guilds/" + guildID + "/roles/" + roleID + "/connections/configuration"
}

func (EndpointSet) MessageRequestsSupplementalData() string {
	return "/users/@me/message-requests/supplemental-data"
}

func (EndpointSet) ConnectRequestCreate() string {
	return "/consoles/connect-request"
}

func (EndpointSet) ConnectRequest(connectRequestID string) string {
	return "/consoles/connect-request/" + connectRequestID
}

func (EndpointSet) ConsolesDevices(consoleID string) string {
	return "/consoles/" + consoleID + "/devices"
}

func (EndpointSet) ConsolesDevicesCommands(consoleID, deviceID string) string {
	return "/consoles/" + consoleID + "/devices/" + deviceID + "/commands"
}

func (EndpointSet) ConsolesDevicesCommand(consoleID, deviceID, commandID string) string {
	return "/consoles/" + consoleID + "/devices/" + deviceID + "/commands/" + commandID
}

func (EndpointSet) EligibleApplicationSubscriptionGuilds() string {
	return "/users/@me/billing/eligible-application-subscription-guilds"
}

func (EndpointSet) ApplicationUserRoleConnections() string {
	return "/users/@me/applications/role-connections"
}

func (EndpointSet) GetSavedMessages() string {
	return "/users/@me/saved-messages"
}

func (EndpointSet) GetBookmarks() string {
	return "/users/@me/saved-messages/bookmarks"
}

func (EndpointSet) PutSavedMessage(savedMessageID, p1 string) string {
	return "/users/@me/saved-messages/" + savedMessageID + "/" + p1
}

func (EndpointSet) DeleteSavedMessage(savedMessageID, p1 string) string {
	return "/users/@me/saved-messages/" + savedMessageID + "/" + p1
}

func (EndpointSet) GetReferralsRemaining() string {
	return "/users/@me/referrals/eligibility"
}

func (EndpointSet) GetReferralEligibleUsers() string {
	return "/users/@me/referrals/eligible-users"
}

func (EndpointSet) CreateReferral(referral string) string {
	return "/users/@me/referrals/" + referral
}

func (EndpointSet) ContextualReferralUpsellDismissals() string {
	return "/users/@me/contextual-referral-upsell-dismissals"
}

func (EndpointSet) FamilyCenterTeenActivity(familyCenter string) string {
	return "/family-center/" + familyCenter + "/activity"
}

func (EndpointSet) FamilyCenterTeenActivityMe() string {
	return "/family-center/@me"
}

func (EndpointSet) FamilyCenterTeenActivityMore(moreActivityID, p1, p2, p3 string) string {
	return "/family-center/more-activity/" + moreActivityID + "/" + p1 + "/" + p2 + "/" + p3
}

func (EndpointSet) FamilyCenterLinkedUsers() string {
	return "/users/@me/linked-users"
}

func (EndpointSet) FamilyCenterLinkCode() string {
	return "/family-center/@me/link-code"
}

func (EndpointSet) FamilyCenterConnectionPrerequisites() string {
	return "/family-center/connection-prerequisites"
}

func (EndpointSet) FamilyCenterFetchTeenUser(teenUserID string) string {
	return "/family-center/teen-user/" + teenUserID
}

func (EndpointSet) FamilyCenterTeenSettingsAndConsents(familyCenter string) string {
	return "/family-center/" + familyCenter + "/settings-and-consents"
}

func (EndpointSet) FamilyCenterTeenSettings(familyCenter string) string {
	return "/family-center/" + familyCenter + "/settings-proto"
}

func (EndpointSet) FamilyCenterTeenConsents(familyCenter string) string {
	return "/family-center/" + familyCenter + "/consents"
}

func (EndpointSet) FamilyCenterShareIarWithParents() string {
	return "/family-center/share-iar-with-parents"
}

func (EndpointSet) FamilyCenterRestrictedScheduleRule(familyCenter string) string {
	return "/family-center/" + familyCenter + "/restricted-schedule/rule"
}

func (EndpointSet) FamilyCenterRestrictedScheduleRules(familyCenter, rule string) string {
	return "/family-center/" + familyCenter + "/restricted-schedule/rules/" + rule
}

func (EndpointSet) ReferralOfferIDResolve(referral string) string {
	return "/referrals/" + referral
}

func (EndpointSet) BadgeIcon(badgeIcon string) string {
	return "/badge-icons/" + badgeIcon + ".png"
}

func (EndpointSet) FinishMFACheck() string {
	return "/mfa/finish"
}

func (EndpointSet) CreateReverseTrial() string {
	return "/user-offers/reverse-trial"
}

func (EndpointSet) CreateUserOffer(p0, create string) string {
	return "/user-offers/create/" + create + "/" + p0
}

func (EndpointSet) UpdateUserOffer(p0, userOfferID string) string {
	return "/user-offers/" + userOfferID + "/" + p0
}

func (EndpointSet) UserOffers() string {
	return "/user-offers"
}

func (EndpointSet) UserOfferIDs() string {
	return "/user-offer-ids"
}

func (EndpointSet) GuildMembersUnusualDMActivity(guildID string) string {
	return "/guilds/" + guildID + "/members/unusual-dm-activity"
}

func (EndpointSet) SafetyHub() string {
	return "/safety-hub/@me"
}

func (EndpointSet) SafetyHubRequestReview(requestReview string) string {
	return "/safety-hub/request-review/" + requestReview
}

func (EndpointSet) SafetyHubRequestSuspendedUserReview(requestReview string) string {
	return "/safety-hub/suspended/request-review/" + requestReview
}

func (EndpointSet) SafetyHubSuspended() string {
	return "/safety-hub/suspended/@me"
}

func (EndpointSet) SafetyHubRequestSuspendedAgeVerification() string {
	return "/safety-hub/suspended/request-verification"
}

func (EndpointSet) SafetyHubRequestSuspendedAgeVerificationV2() string {
	return "/safety-hub/suspended/request-verification/v2"
}

func (EndpointSet) SafetyHubCheckSuspendedAgeVerification() string {
	return "/safety-hub/suspended/check-verification"
}

func (EndpointSet) SafetyHubCheckSuspendedAgeVerificationV2() string {
	return "/safety-hub/suspended/check-verification/v2"
}

func (EndpointSet) SafetyHubGetSuspendedAgeVerificationMethods() string {
	return "/age-verification/suspended/methods"
}

func (EndpointSet) InitiateChannelPrompts() string {
	return "/initiate-prompts"
}

func (EndpointSet) ForceSendPrompt(p0 string) string {
	return "/" + p0 + "/force-send-prompt"
}

func (EndpointSet) ExplicitMediaReportFalsePositive() string {
	return "/attachments/report-false-positive"
}

func (EndpointSet) ExplicitMediaSenderReportFalsePositive() string {
	return "/attachments/sender-report-false-positive"
}

func (EndpointSet) BulkGuildBanV2(guildID string) string {
	return "/guilds/" + guildID + "/bulk-ban/v2"
}

func (EndpointSet) BulkGuildRole(guildID string) string {
	return "/guilds/" + guildID + "/bulk/role"
}

func (EndpointSet) BulkGuildKick(guildID string) string {
	return "/guilds/" + guildID + "/bulk/kick"
}

func (EndpointSet) BulkGuildTimeout(guildID string) string {
	return "/guilds/" + guildID + "/bulk/timeout"
}

func (EndpointSet) ExplicitMediaScanMessages(channelID string) string {
	return "/channels/" + channelID + "/explicit-media"
}

func (EndpointSet) ExplicitMediaScanMultiChannelMessages() string {
	return "/messages/explicit-media"
}

func (EndpointSet) PollAnswers(channelID, pollID string) string {
	return "/channels/" + channelID + "/polls/" + pollID + "/answers/@me"
}

func (EndpointSet) PollExpire(channelID, pollID string) string {
	return "/channels/" + channelID + "/polls/" + pollID + "/expire"
}

func (EndpointSet) PollAnswerVoters(channelID, messageID, answerID string) string {
	return "/channels/" + channelID + "/polls/" + messageID + "/answers/" + answerID
}

func (EndpointSet) Checkpoint() string {
	return "/checkpoint"
}

func (EndpointSet) CheckpointComplete() string {
	return "/checkpoint/complete"
}

func (EndpointSet) CheckpointReset() string {
	return "/checkpoint/reset"
}

func (EndpointSet) QuestsCurrentQuests() string {
	return "/quests/@me"
}

func (EndpointSet) OrbsArcadeGames() string {
	return "/orbs-arcade/games/@me"
}

func (EndpointSet) OrbsArcadeClaimRewards(gameID string) string {
	return "/orbs-arcade/games/" + gameID + "/rewards/claim"
}

func (EndpointSet) OrbsArcadeResetGame(gameID string) string {
	return "/orbs-arcade/games/" + gameID + "/reset"
}

func (EndpointSet) OrbsArcadeGameEnrollment(gameID string) string {
	return "/orbs-arcade/games/" + gameID + "/enrollment"
}

func (EndpointSet) QuestsClaimedQuests() string {
	return "/quests/@me/claimed"
}

func (EndpointSet) Quest(questID string) string {
	return "/quests/" + questID
}

func (EndpointSet) QuestPreview(questID string) string {
	return "/quests/" + questID + "/preview"
}

func (EndpointSet) QuestsInPlatformCheck(questID string) string {
	return "/quests/" + questID + "/in-platform/check"
}

func (EndpointSet) QuestsEnroll(questID string) string {
	return "/quests/" + questID + "/enroll"
}

func (EndpointSet) QuestOnConsoleStart(questID string) string {
	return "/quests/" + questID + "/console/start"
}

func (EndpointSet) QuestOnConsoleStop(questID string) string {
	return "/quests/" + questID + "/console/stop"
}

func (EndpointSet) QuestsHeartbeat(questID string) string {
	return "/quests/" + questID + "/heartbeat"
}

func (EndpointSet) QuestsVideoProgress(questID string) string {
	return "/quests/" + questID + "/video-progress"
}

func (EndpointSet) QuestsRewardCode(questID string) string {
	return "/quests/" + questID + "/reward-code"
}

func (EndpointSet) QuestsClaimReward(questID string) string {
	return "/quests/" + questID + "/claim-reward"
}

func (EndpointSet) QuestsDismissContent(questID, dismissibleContent string) string {
	return "/quests/" + questID + "/dismissible-content/" + dismissibleContent + "/dismiss"
}

func (EndpointSet) DismissibleContentArbitrate() string {
	return "/dismissible-content/arbitrate"
}

func (EndpointSet) QuestsPreviewStatus(questID string) string {
	return "/quests/" + questID + "/preview/status"
}

func (EndpointSet) QuestsPreviewDismissibility(questID string) string {
	return "/quests/" + questID + "/preview/dismissibility"
}

func (EndpointSet) QuestsPreviewComplete(questID string) string {
	return "/quests/" + questID + "/preview/complete"
}

func (EndpointSet) QuestsResetRecentQuestCompletions() string {
	return "/quests/reset-recent-quest-completions"
}

func (EndpointSet) AdsIosAttributionSignPayload() string {
	return "/ads/ios-attributions/sign-payload"
}

func (EndpointSet) QuestFetchQuestToDeliver() string {
	return "/quests/decision"
}

func (EndpointSet) QuestEarnedDecision(questIds, content, clientHeartbeatSessionId string) string {
	p := "/quests/earned-decision?quest_ids=" + questIds + "&content=" + content
	if clientHeartbeatSessionId != "" {
		p += "&client_heartbeat_session_id=" + clientHeartbeatSessionId
	}
	return p
}

func (EndpointSet) AttachmentsRefreshURLs() string {
	return "/attachments/refresh-urls"
}

func (EndpointSet) GameInvite(p0 string) string {
	return "/game-invite/@me/" + p0
}

func (EndpointSet) GameInvites() string {
	return "/game-invite/@me"
}

func (EndpointSet) AddSafetyWarning(channelID string) string {
	return "/channels/" + channelID + "/add-safety-warning"
}

func (EndpointSet) DeleteSafetyWarnings(channelID string) string {
	return "/channels/" + channelID + "/safety-warnings"
}

func (EndpointSet) SafetyWarningFalsePositive(channelID string) string {
	return "/channels/" + channelID + "/safety-warning/report-false-positive"
}

func (EndpointSet) MyContentInventory(refreshToken string) string {
	p := "/content-inventory/users/@me"
	if refreshToken != "" {
		p += "?refresh_token=" + refreshToken
	}
	return p
}

func (EndpointSet) ContentInventoryOutbox(userID string) string {
	return "/content-inventory/users/" + userID + "/outbox"
}

func (EndpointSet) DeleteMyContentInventoryOutboxEntryHistory(id string) string {
	return "/content-inventory/users/@me/outbox/entries/id/" + id + "/history"
}

func (EndpointSet) MySpotifyContentInventory() string {
	return "/content-inventory/users/@me/spotify"
}

func (EndpointSet) MyContentInventoryApplication(applicationID string) string {
	return "/content-inventory/users/@me/applications/" + applicationID
}

func (EndpointSet) TenureRewardSync() string {
	return "/users/@me/tenure-reward/sync"
}

func (EndpointSet) StoreLayout(applicationID string) string {
	return "/applications/" + applicationID + "/store-layout"
}

func (EndpointSet) CheckoutRecovery() string {
	return "/users/@me/billing/checkout-recovery"
}

func (EndpointSet) CampaignContext() string {
	return "/users/@me/billing/campaign-context"
}

func (EndpointSet) SimilarGames(similarGameID string) string {
	return "/content-inventory/users/@me/similar-games/" + similarGameID
}

func (EndpointSet) VoicePublicKeys() string {
	return "/voice/public-keys"
}

func (EndpointSet) VoiceMatchPublicKey(voice string) string {
	return "/voice/" + voice + "/match-public-key"
}

func (EndpointSet) AccountRevert() string {
	return "/auth/revert"
}

func (EndpointSet) VirtualCurrencyUserBalance() string {
	return "/users/@me/virtual-currency/balance"
}

func (EndpointSet) VirtualCurrencyUserTotalRedeemed() string {
	return "/users/@me/virtual-currency/total-redeemed"
}

func (EndpointSet) OrbUserChallengesList() string {
	return "/users/@me/achievements/list?reward_type=orbs"
}

func (EndpointSet) OrbUserChallengeClaim(achievementID string) string {
	return "/users/@me/achievements/" + achievementID + "/claim"
}

func (EndpointSet) OrbUserChallengesUnreadState() string {
	return "/users/@me/achievements/unread-state"
}

func (EndpointSet) OrbUserChallengesUnreadStateAck() string {
	return "/users/@me/achievements/unread-ack"
}

func (EndpointSet) IgnoreUser(relationship string) string {
	return "/users/@me/relationships/" + relationship + "/ignore"
}

func (EndpointSet) ScheduledMessages() string {
	return "/users/@me/scheduled-messages"
}

func (EndpointSet) ScheduledMessage(scheduledMessageID string) string {
	return "/users/@me/scheduled-messages/" + scheduledMessageID
}

func (EndpointSet) ScheduledMessageSend(scheduledMessageID string) string {
	return "/users/@me/scheduled-messages/" + scheduledMessageID + "/send"
}

func (EndpointSet) HolidayRedeemPrize() string {
	return "/holidays/redeem-prize"
}

func (EndpointSet) AppliedBoostModifyEndDate() string {
	return "/debug/applied-boosts/ends-at"
}

func (EndpointSet) SendPowerupsSystemMessage(guildID string) string {
	return "/guilds/" + guildID + "/powerups-system-message"
}

func (EndpointSet) SafetyFlowsTask() string {
	return "/safety-flows/task"
}

func (EndpointSet) SafetyFlowsResendVerificationCode() string {
	return "/safety-flows/resend/email/reverification/pincode"
}

func (EndpointSet) ApexExperimentsMetadata() string {
	return "/apex/experiments/metadata"
}

func (EndpointSet) ApexExperiments() string {
	return "/apex/experiments"
}

func (EndpointSet) ConferenceModeGuilds() string {
	return "/conference-mode/guilds"
}

func (EndpointSet) ConferenceModeVoiceChannels(conferenceMode string) string {
	return "/conference-mode/" + conferenceMode + "/channels"
}

func (EndpointSet) ConferenceModeVoiceChannel(channelID string) string {
	return "/conference-mode/channels/" + channelID
}

func (EndpointSet) ConferenceModeVoiceChannelUsers(channelID string) string {
	return "/conference-mode/channels/" + channelID + "/users"
}

func (EndpointSet) ConferenceModeEvents() string {
	return "/conference-mode/events"
}

func (EndpointSet) ConferenceModeConferences() string {
	return "/conference-mode/conference"
}

func (EndpointSet) GuildMigratePinPermission(guildID string) string {
	return "/guilds/" + guildID + "/migrate-pin-permission"
}

func (EndpointSet) GuildMigrateSlowmodePermission(guildID string) string {
	return "/guilds/" + guildID + "/migrate-bypass-slowmode-permission"
}

func (EndpointSet) QuestsGetDecisions() string {
	return "/quests/get-decisions"
}

func (EndpointSet) QuestsCreativePreview() string {
	return "/quests/preview"
}

func (EndpointSet) QuestsCreativesClaimReward(creative string) string {
	return "/quests/creatives/" + creative + "/claim-reward"
}

func (EndpointSet) QuestsCreativesDismiss(creative string) string {
	return "/quests/creatives/" + creative + "/dismiss"
}

func (EndpointSet) AdsCreativesPreviewDeliveryState(creative string) string {
	return "/ads/creatives/" + creative + "/preview/delivery-state"
}

func (EndpointSet) AdsCreativesPreviewDeliveryStateLookback() string {
	return "/ads/creatives/preview/delivery-state"
}

func (EndpointSet) QuestsAppStoreMetadata() string {
	return "/quests/appstore-metadata"
}

func (EndpointSet) GameAnnouncementsLatest() string {
	return "/games/announcements/latest"
}

func (EndpointSet) GameAnnouncements(gameID string) string {
	return "/games/" + gameID + "/announcements"
}

func (EndpointSet) GameOrganization(guildID string) string {
	return "/guilds/" + guildID + "/game-organizations"
}

func (EndpointSet) GameOrganizations() string {
	return "/game-organizations"
}

func (EndpointSet) GameOrganizationLink(gameOrganization string) string {
	return "/game-organizations/" + gameOrganization
}

func (EndpointSet) LinkableGameOrganizations(p0 string) string {
	return "/game-organizations/linkable/@me/" + p0
}

func (EndpointSet) GameOrganizationInvites(gameOrganization, p1 string) string {
	return "/game-organizations/" + gameOrganization + "/" + p1 + "/invites"
}

func (EndpointSet) GameOrganizationInvite(gameOrganizationInviteID string) string {
	return "/game-organization-invites/" + gameOrganizationInviteID
}

func (EndpointSet) GameOrganizationInviteJoin(gameOrganizationInviteID string) string {
	return "/game-organization-invites/" + gameOrganizationInviteID + "/join"
}

func (EndpointSet) GameOrganizationInviteCharacters(gameOrganizationInviteID string) string {
	return "/game-organization-invites/" + gameOrganizationInviteID + "/characters"
}

func (EndpointSet) GameOrganizationsInvitable() string {
	return "/game-organizations/invitable/@me"
}

func (EndpointSet) GuildRoom(guildID, room string) string {
	return "/guilds/" + guildID + "/rooms/" + room
}

func (EndpointSet) GuildRoomConnect(guildID, room string) string {
	return "/guilds/" + guildID + "/rooms/" + room + "/connect"
}

func (EndpointSet) GuildRoomUpdate(guildID, room string) string {
	return "/guilds/" + guildID + "/rooms/" + room + "/update"
}

func (EndpointSet) GuildRoomObjectCreate(guildID, room string) string {
	return "/guilds/" + guildID + "/rooms/" + room + "/objects"
}

func (EndpointSet) GuildRoomObjectUpdate(guildID, room, object string) string {
	return "/guilds/" + guildID + "/rooms/" + room + "/objects/" + object + "/update"
}

func (EndpointSet) GuildRoomObjectDelete(guildID, room, object string) string {
	return "/guilds/" + guildID + "/rooms/" + room + "/objects/" + object
}

func (EndpointSet) ConjureProjects() string {
	return "/conjure/projects"
}

func (EndpointSet) ConjureUserProjects() string {
	return "/conjure/users/@me/projects"
}

func (EndpointSet) ConjureProject(projectID string) string {
	return "/conjure/projects/" + projectID
}

func (EndpointSet) ConjureProjectUnpublish(projectID string) string {
	return "/conjure/projects/" + projectID + "/unpublish"
}

func (EndpointSet) ConjureProjectLimit() string {
	return "/conjure/project-limit"
}

func (EndpointSet) ConjureModelSettings() string {
	return "/conjure/model-settings"
}

func (EndpointSet) ConjureProjectWsTicket(projectID string) string {
	return "/conjure/projects/" + projectID + "/ws-ticket"
}

func (EndpointSet) ConjureProjectRemixTicket(projectID string) string {
	return "/conjure/projects/" + projectID + "/remix-ticket"
}

func (EndpointSet) ConjureProjectPreviewDM(projectID string) string {
	return "/conjure/projects/" + projectID + "/preview-dm"
}

func (EndpointSet) ConjureApplicationChannels(applicationID string) string {
	return "/conjure/applications/" + applicationID + "/channels"
}

func (EndpointSet) GuildSpaceImageTextWidgetImage(guildSpace, imageTextWidgetID, p2, ext string) string {
	return "/guild-space/" + guildSpace + "/image-text-widget/" + imageTextWidgetID + "/" + p2 + "." + ext
}

func (EndpointSet) GuildSpaceBanner(guildSpace, banner, ext string) string {
	return "/guild-space/" + guildSpace + "/banner/" + banner + "." + ext
}
