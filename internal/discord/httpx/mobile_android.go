package httpx

import (
	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/internal/discord/identity"
)

type platform = mobile

func newPlatform(*identity.Identity, Options) *platform { return &mobile{androidhost.DefaultNetwork} }
