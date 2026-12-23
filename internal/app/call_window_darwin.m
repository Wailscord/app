#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <dispatch/dispatch.h>

extern bool wailscordAddPaymentPrivacyRules(WKUserContentController *controller);
extern uint64_t wailscordPaymentSDKDocumentGeneration(WKWebView *webView);

static WKContentRuleList *callWindowRules;
void wailscordPrepareCallWindowRules(void) {
    if (@available(macOS 11.0, *)) {
        static dispatch_once_t once;
        dispatch_once(&once, ^{
            NSString *source = @"[{\"trigger\":{\"url-filter\":\".*\"},\"action\":{\"type\":\"block\"}},"
                @"{\"trigger\":{\"url-filter\":\"^blob:\",\"resource-type\":[\"image\",\"media\"]},"
                @"\"action\":{\"type\":\"ignore-previous-rules\"}},"
                @"{\"trigger\":{\"url-filter\":\"^data:image/\",\"resource-type\":[\"image\"]},"
                @"\"action\":{\"type\":\"ignore-previous-rules\"}}]";
            [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:@"Wailscord-CallWindow-v1"
                encodedContentRuleList:source completionHandler:^(WKContentRuleList *rules, NSError *error) {
                    if (error || !rules) return;
                    dispatch_async(dispatch_get_main_queue(), ^{ callWindowRules = [rules retain]; });
                }];
        });
    }
}

@interface WailscordCallWindow : NSObject <NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply> {
    WKWebView *_owner;
    WKWebView *_view;
    NSWindow *_window;
    NSMutableSet *_siblings;
    uint64_t _generation;
    void (^_closed)(id, NSString *);
    void (^_modeChanged)(id, NSString *);
    BOOL _transition;
}
- (WKWebView *)show:(WKWebView *)owner configuration:(WKWebViewConfiguration *)config features:(WKWindowFeatures *)features siblings:(NSMutableSet *)siblings;
- (void)close;
@end

@implementation WailscordCallWindow
- (WKWebView *)show:(WKWebView *)owner configuration:(WKWebViewConfiguration *)config features:(WKWindowFeatures *)features siblings:(NSMutableSet *)siblings {
    if (@available(macOS 11.0, *)) {
        _generation = wailscordPaymentSDKDocumentGeneration(owner);
        if (!_generation || !owner.window) return nil;
        WKUserContentController *controller = [[[WKUserContentController alloc] init] autorelease];
        if (!callWindowRules || !wailscordAddPaymentPrivacyRules(controller)) return nil;
        [controller addContentRuleList:callWindowRules];
        config.userContentController = controller;
        [controller addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"callWindow"];
        NSRect screen = (owner.window.screen ?: NSScreen.mainScreen).visibleFrame;
        CGFloat width = MIN(screen.size.width, MAX(320, features.width ? features.width.doubleValue : 854));
        CGFloat height = MIN(screen.size.height, MAX(180, features.height ? features.height.doubleValue : 480));
        NSPoint origin = NSMakePoint(NSMidX(owner.window.frame) - width / 2, NSMidY(owner.window.frame) - height / 2);
        if (features.x && features.y) {
            origin.x = features.x.doubleValue;
            origin.y = NSMaxY(NSScreen.screens.firstObject.frame) - features.y.doubleValue - height;
            NSRect wanted = NSMakeRect(origin.x, origin.y, width, height);
            for (NSScreen *candidate in NSScreen.screens) {
                if (NSPointInRect(NSMakePoint(NSMidX(wanted), NSMidY(wanted)), candidate.frame)) {
                    screen = candidate.visibleFrame;
                    break;
                }
            }
        }
        NSRect rect = NSMakeRect(origin.x, origin.y, MIN(width, screen.size.width), MIN(height, screen.size.height));
        NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable;
        _window = [[NSWindow alloc] initWithContentRect:rect styleMask:style backing:NSBackingStoreBuffered defer:NO];
        _window.releasedWhenClosed = NO;
        _window.contentMinSize = NSMakeSize(320, 180);
        NSRect frame = _window.frame;
        frame.origin.x = MAX(NSMinX(screen), MIN(frame.origin.x, NSMaxX(screen) - frame.size.width));
        frame.origin.y = MAX(NSMinY(screen), MIN(frame.origin.y, NSMaxY(screen) - frame.size.height));
        [_window setFrame:frame display:NO];
        _window.title = @"Wailscord";
        _window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
        _window.backgroundColor = NSColor.blackColor;
        _window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
        _window.delegate = self;
        _view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, rect.size.width, rect.size.height) configuration:config];
        _view.navigationDelegate = self;
        _view.UIDelegate = self;
        _view.allowsLinkPreview = NO;
        _view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        _owner = owner;
        _siblings = siblings;
        [_siblings addObject:self];
        _window.contentView = _view;
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(parentClosed:) name:NSWindowWillCloseNotification object:owner.window];
        [_window makeKeyAndOrderFront:nil];
        [_window makeFirstResponder:_view];
        return _view;
    }
    return nil;
}
- (BOOL)fullScreen { return (_window.styleMask & NSWindowStyleMaskFullScreen) != 0; }
- (void)finishTransition:(NSString *)error {
    _transition = NO;
    if (!_modeChanged) return;
    void (^reply)(id, NSString *) = _modeChanged;
    _modeChanged = nil;
    reply(error ? nil : @(self.fullScreen), error);
    [reply release];
}
- (void)windowWillEnterFullScreen:(NSNotification *)note { _transition = YES; }
- (void)windowWillExitFullScreen:(NSNotification *)note { _transition = YES; }
- (void)windowDidEnterFullScreen:(NSNotification *)note { [self finishTransition:nil]; }
- (void)windowDidExitFullScreen:(NSNotification *)note { [self finishTransition:nil]; }
- (void)windowDidFailToEnterFullScreen:(NSWindow *)window { [self finishTransition:@"Could not enter fullscreen"]; }
- (void)windowDidFailToExitFullScreen:(NSWindow *)window { [self finishTransition:@"Could not exit fullscreen"]; }
- (void)close { if (_generation) [_window close]; }
- (void)parentClosed:(NSNotification *)note { [self close]; }
- (void)windowWillClose:(NSNotification *)note {
    [[self retain] autorelease];
    _generation = 0;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    _window.delegate = nil;
    _view.UIDelegate = nil;
    _view.navigationDelegate = nil;
    if (_closed) { _closed(@YES, nil); [_closed release]; _closed = nil; }
    [self finishTransition:@"Window closed"];
    if (@available(macOS 11.0, *)) [_view.configuration.userContentController removeAllScriptMessageHandlers];
    [_view stopLoading];
    [_siblings removeObject:self];
    _siblings = nil;
    _owner = nil;
}
- (void)dealloc {
    [_view release];
    [_window release];
    [super dealloc];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message
    replyHandler:(void (^)(id, NSString *))reply {
    if (!_generation || _generation != wailscordPaymentSDKDocumentGeneration(_owner) || !message.frameInfo.isMainFrame ||
        message.webView != _view || _view.window != _window || !_owner.window || ![message.body isKindOfClass:NSString.class]) {
        reply(nil, @"Call window closed");
        [self close];
        return;
    }
    NSString *command = message.body;
    if ([command isEqualToString:@"closed"] && !_closed) { _closed = [reply copy]; return; }
    BOOL waitForFull = [command isEqualToString:@"expanded"];
    if ((waitForFull || [command isEqualToString:@"restored"]) && !_modeChanged) {
        if (!_transition && self.fullScreen == waitForFull) reply(@(self.fullScreen), nil);
        else _modeChanged = [reply copy];
        return;
    }
    if ([command isEqualToString:@"fullscreen"]) {
        if (!_transition) [_window toggleFullScreen:nil];
        reply(@YES, nil);
        return;
    }
    if ([command isEqualToString:@"pin"]) _window.level = NSFloatingWindowLevel;
    else if ([command isEqualToString:@"unpin"]) _window.level = NSNormalWindowLevel;
    else if ([command isEqualToString:@"main"]) [_owner.window makeKeyAndOrderFront:nil];
    else if ([command isEqualToString:@"focus"]) [_window makeKeyAndOrderFront:nil];
    else if ([command isEqualToString:@"title"]) _window.title = _view.title.length ? _view.title : @"Wailscord";
    else { reply(nil, @"Unsupported window action"); return; }
    reply(@(_window.level == NSFloatingWindowLevel), nil);
}
- (void)webViewDidClose:(WKWebView *)webView { [self close]; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView { [self close]; }
- (WKWebView *)webView:(WKWebView *)webView createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features { return nil; }
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    decisionHandler(WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)response
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler { decisionHandler(WKNavigationResponsePolicyCancel); }
- (void)webView:(WKWebView *)webView requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
    initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type
    decisionHandler:(void (^)(WKPermissionDecision))decisionHandler API_AVAILABLE(macos(12.0)) { decisionHandler(WKPermissionDecisionDeny); }
@end

WKWebView *wailscordCreateCallWindow(WKWebView *owner, WKWebViewConfiguration *config, WKWindowFeatures *features, NSMutableSet *siblings) {
    WailscordCallWindow *window = [[[WailscordCallWindow alloc] init] autorelease];
    return [window show:owner configuration:config features:features siblings:siblings];
}
