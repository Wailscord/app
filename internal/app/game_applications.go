package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

type gameApplicationMetadata struct {
	ID                      snowflake.ID `json:"id"`
	Name                    string       `json:"name"`
	Icon                    *string      `json:"icon,omitempty"`
	Type                    int          `json:"type"`
	ParentID                snowflake.ID `json:"parent_id"`
	ConnectionEntrypointURL string       `json:"connection_entrypoint_url"`
	PrivacyPolicyURL        *string      `json:"privacy_policy_url,omitempty"`
	TermsOfServiceURL       *string      `json:"terms_of_service_url,omitempty"`
	RPCOrigins              []string     `json:"rpc_origins,omitempty"`
	LinkedGames             []struct {
		ID          snowflake.ID             `json:"id"`
		Type        int                      `json:"type"`
		Application *gameApplicationMetadata `json:"application"`
	} `json:"linked_games"`
}

type GameApplicationState struct {
	ApplicationID           snowflake.ID `json:"applicationId"`
	ConnectionApplicationID snowflake.ID `json:"connectionApplicationId,omitempty"`
	ConnectionEntrypointURL string       `json:"connectionEntrypointUrl,omitempty"`
	IsLaunchable            bool         `json:"isLaunchable"`
	IsConnected             bool         `json:"isConnected"`
	CanAuthorizeRPC         bool         `json:"canAuthorizeRPC"`
}

type gameCommand struct {
	ctx                context.Context
	cancel             context.CancelFunc
	rest               *rest.Client
	valid              func() error
	commit             func(func() error) error
	document           *paymentSDKDocument
	documentGeneration uint64
}

func (s *AppService) gameCommand(ctx context.Context, account snowflake.ID, sessionID, documentID string) (*gameCommand, error) {
	return s.gameCommandWithTimeout(ctx, account, sessionID, documentID, 20*time.Second)
}

func (s *AppService) gameCommandWithTimeout(ctx context.Context, account snowflake.ID, sessionID, documentID string, timeout time.Duration) (*gameCommand, error) {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return nil, err
	}
	document, generation, active := s.paymentSDK.authorizeDocument(window, documentID)
	if !active {
		return nil, errors.New("game command requires the originating main document capability")
	}
	s.watchPaymentSDKHosts()
	login, err := s.c.sess.BeginGameCommand(account, sessionID)
	if err != nil {
		return nil, err
	}
	a := s.c.app.Load()
	request, cancel := context.WithTimeout(ctx, timeout)
	current := func() bool {
		original, currentGeneration, active := s.paymentSDK.authorizeDocument(window, documentID)
		main, exists := a.Window.GetByName(MainWindow)
		return request.Err() == nil && active && original == document && currentGeneration == generation &&
			s.c.app.Load() == a && a.Context().Err() == nil && exists && main == window && login.Current()
	}
	valid := func() error {
		if !current() {
			return errors.New("game command session or document changed")
		}
		return paymentSDKDocumentValid(request, document)
	}
	if err := valid(); err != nil {
		cancel()
		return nil, err
	}
	commit := func(action func() error) error {
		return withGameDocument(request, document, current, func() error {
			return login.Commit(request, action)
		})
	}
	return &gameCommand{ctx: request, cancel: cancel, rest: login.REST, valid: valid, commit: commit, document: document, documentGeneration: generation}, nil
}

func fetchGameApplication(ctx context.Context, rc *rest.Client, id snowflake.ID) (*gameApplicationMetadata, error) {
	if id == 0 {
		return nil, errors.New("application ID required")
	}
	raw, err := rc.Do(ctx, http.MethodGet, "/applications/public", url.Values{"application_ids": {id.String()}}, nil)
	if err != nil {
		return nil, err
	}
	var applications []gameApplicationMetadata
	if json.Unmarshal(raw, &applications) != nil {
		return nil, errors.New("invalid application metadata")
	}
	for _, application := range applications {
		if application.ID == id && application.Name != "" {
			return &application, nil
		}
	}
	return nil, errors.New("application metadata unavailable")
}

func (command *gameCommand) connectionApplication(id snowflake.ID) (*gameApplicationMetadata, error) {
	application, err := fetchGameApplication(command.ctx, command.rest, id)
	if err != nil {
		return nil, err
	}
	if err := command.valid(); err != nil {
		return nil, err
	}
	if application.Type != 5 {
		return application, nil
	}
	for _, game := range application.LinkedGames {
		if game.Type != 2 {
			continue
		}
		if game.Application != nil && game.Application.ID == game.ID {
			return game.Application, nil
		}
		application, err = fetchGameApplication(command.ctx, command.rest, game.ID)
		if err != nil {
			return nil, err
		}
		if err := command.valid(); err != nil {
			return nil, err
		}
		return application, nil
	}
	return nil, nil
}

func (s *AppService) gameLaunchState(id snowflake.ID, checkRegistration bool) (launchable, connected bool, err error) {
	if rpc := s.c.gameRPC.Load(); rpc != nil {
		if connected, _ = rpc.status(id); connected {
			return true, true, nil
		}
	}
	if !checkRegistration {
		return false, false, nil
	}
	target, err := registeredGameLaunchTarget(id)
	return target != "", false, err
}

func (s *AppService) LaunchableGame(ctx context.Context, account snowflake.ID, sessionID string, ids []snowflake.ID, document string) (snowflake.ID, error) {
	if len(ids) == 0 || len(ids) > 2 || ids[0] == 0 || len(ids) == 2 && ids[1] == 0 {
		return 0, errors.New("expected a game and optionally its alternate application")
	}
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return 0, err
	}
	defer command.cancel()
	var selected snowflake.ID
	for _, id := range ids {
		launchable, _, err := s.gameLaunchState(id, true)
		if err != nil {
			return 0, errors.New("could not resolve game availability")
		}
		if launchable {
			selected = id
			break
		}
	}
	if err := command.valid(); err != nil {
		return 0, err
	}
	return selected, nil
}

func (s *AppService) LibraryLaunchers(ctx context.Context, account snowflake.ID, sessionID, document string) (map[string]string, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, err
	}
	defer command.cancel()
	result := make(map[string]string)
	for id, checkRegistration := range s.c.sess.State().LibraryGames() {
		if err := command.ctx.Err(); err != nil {
			return nil, err
		}
		launchable, connected, err := s.gameLaunchState(id, checkRegistration)
		if err != nil || !launchable {
			continue
		}
		if connected {
			result[id.String()] = "running"
		} else {
			result[id.String()] = "registered"
		}
	}
	if err := command.valid(); err != nil {
		return nil, err
	}
	return result, nil
}

func (s *AppService) RunningGame(ctx context.Context, account snowflake.ID, sessionID string, application snowflake.ID, document string) (bool, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return false, err
	}
	defer command.cancel()
	rpc := s.c.gameRPC.Load()
	if rpc == nil || application == 0 {
		return false, nil
	}
	connected, _ := rpc.status(application)
	if err := command.valid(); err != nil {
		return false, err
	}
	return connected, nil
}

func (s *AppService) ConnectedGames(ctx context.Context, account snowflake.ID, sessionID, document string) ([]snowflake.ID, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, err
	}
	defer command.cancel()
	games := []snowflake.ID{}
	if rpc := s.c.gameRPC.Load(); rpc != nil {
		games = rpc.applications()
	}
	if library, err := s.c.sess.GameLibrary(account); err == nil {
		registered, err := library.Recognized()
		if err != nil {
			return nil, err
		}
		for _, game := range registered {
			if game.Path != "" && !slices.Contains(games, game.GameID) {
				games = append(games, game.GameID)
			}
		}
	}
	if err := command.valid(); err != nil {
		return nil, err
	}
	return games, nil
}

func (s *AppService) GameApplication(ctx context.Context, account snowflake.ID, sessionID string, applicationID snowflake.ID, document string) (GameApplicationState, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return GameApplicationState{}, err
	}
	defer command.cancel()
	connection, err := command.connectionApplication(applicationID)
	if err != nil {
		return GameApplicationState{}, err
	}
	result := GameApplicationState{ApplicationID: applicationID}
	result.IsLaunchable, result.IsConnected, err = s.gameLaunchState(applicationID, true)
	if err != nil {
		return GameApplicationState{}, err
	}
	if rpc := s.c.gameRPC.Load(); rpc != nil && connection != nil {
		_, result.CanAuthorizeRPC = rpc.status(connection.ID)
	}
	if connection != nil {
		result.ConnectionApplicationID = connection.ID
		if target, err := gameAuthorizationURL(connection); err == nil {
			result.ConnectionEntrypointURL = target
		}
	}
	if err := command.valid(); err != nil {
		return GameApplicationState{}, err
	}
	return result, nil
}

func gameAuthorizationURL(connection *gameApplicationMetadata) (string, error) {
	switch connection.ID {
	case 1443033465766281327, 1443349464290168976, 1443350165678198935:
		return "https://aes.sgp.pvp.net/providers/discord/link/v1?origin=Discord", nil
	case 1384671873593512078:
		return "https://account.battle.net/connections/discord", nil
	}
	raw := connection.ConnectionEntrypointURL
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
		return "", errors.New("invalid game authorization URL")
	}
	return raw, nil
}

func (s *AppService) StartGameAuthorization(ctx context.Context, account snowflake.ID, sessionID string, applicationID snowflake.ID, flow, confirmedTarget, document string) (string, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return "", err
	}
	defer command.cancel()
	connection, err := command.connectionApplication(applicationID)
	if err != nil {
		return "", err
	}
	if connection == nil {
		return "", errors.New("connection application unavailable")
	}
	if flow == "rpc" {
		if connection.ID == 0 || connection.ID.String() != confirmedTarget {
			return "", errors.New("game authorization application changed")
		}
		rpc := s.c.gameRPC.Load()
		if rpc == nil {
			return "", errors.New("game RPC is unavailable")
		}
		if err := rpc.authorize(command.ctx, connection.ID, command.valid, command.commit); err != nil {
			return "", err
		}
	} else if flow == "web" {
		target, err := gameAuthorizationURL(connection)
		if err != nil || confirmedTarget != target {
			return "", errors.New("game authorization URL changed or was not confirmed")
		}
		if err := command.valid(); err != nil {
			return "", err
		}
		if err := command.commit(func() error { return dispatchGameURL(target) }); err != nil {
			return "", err
		}
	} else {
		return "", errors.New("unsupported game authorization flow")
	}
	if err := command.valid(); err != nil {
		return "", err
	}
	return flow, nil
}

func (s *AppService) LaunchGame(ctx context.Context, account snowflake.ID, sessionID string, applicationID snowflake.ID, document string, librarySKU *snowflake.ID) error {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return err
	}
	defer command.cancel()
	if _, err := fetchGameApplication(command.ctx, command.rest, applicationID); err != nil {
		return err
	}
	if err := command.valid(); err != nil {
		return err
	}
	if rpc := s.c.gameRPC.Load(); rpc != nil {
		connected, _ := rpc.status(applicationID)
		if connected {
			return command.valid()
		}
	}
	target, err := registeredGameLaunchTarget(applicationID)
	if err != nil {
		return err
	}
	if target == "" {
		return errors.New("game is not installed or registered")
	}
	if err := command.valid(); err != nil {
		return err
	}
	open := func() error { return dispatchGameURL(target) }
	if librarySKU != nil {
		open = s.c.sess.LibraryLaunch(account, applicationID, *librarySKU, open)
	}
	if err := command.commit(open); err != nil {
		return err
	}
	return command.valid()
}
