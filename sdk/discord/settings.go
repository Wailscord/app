package discord

// SettingsRestrictions says which privacy and media settings the account can't change.
type SettingsRestrictions struct {
	// FamilyUnlocked means Family Center doesn't manage the account's settings.
	FamilyUnlocked bool `json:"familyUnlocked"`
	AdsDisabled    bool `json:"adsDisabled"`
	TeenMedia      bool `json:"teenMedia"`
	VerifyMedia    bool `json:"verifyMedia"`
	VerifyRequests bool `json:"verifyRequests"`
	ForceRequests  bool `json:"forceRequests"`
}
