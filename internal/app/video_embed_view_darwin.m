#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import "_cgo_export.h"

extern WKWebView *wailscordPaymentPrivacyWebView(void *nativeWindow);
extern bool wailscordPaymentSDKDocumentMatches(void *nativeWindow, uint64_t generation);
extern bool wailscordAddPaymentPrivacyRules(WKUserContentController *controller);

@interface WailscordActivityWebView : WKWebView
@end

@interface WailscordVideoEmbed : NSObject <WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler> {
    NSWindow *_window;
    WKWebView *_host;
    WKWebView *_view;
    uint64_t _generation;
    uintptr_t _handle;
    NSURL *_base;
    NSString *_playerURL;
    NSString *_options;
    BOOL _allowsFullscreen;
    NSString *_bootstrap;
    NSRect _bounds;
    BOOL _visible;
    BOOL _requested;
    BOOL _loaded;
    BOOL _paused;
    BOOL _suspended;
}
- (instancetype)initWithWindow:(NSWindow *)window generation:(uint64_t)generation handle:(uintptr_t)handle
    base:(NSURL *)base playerURL:(NSString *)playerURL options:(NSString *)options fullscreen:(BOOL)fullscreen bootstrap:(NSString *)bootstrap;
- (void)compile:(NSString *)rules;
- (void)close;
- (void)fail;
- (BOOL)layout:(NSRect)bounds visible:(BOOL)visible;
- (BOOL)pause;
@end

@implementation WailscordVideoEmbed
- (instancetype)initWithWindow:(NSWindow *)window generation:(uint64_t)generation handle:(uintptr_t)handle
    base:(NSURL *)base playerURL:(NSString *)playerURL options:(NSString *)options fullscreen:(BOOL)fullscreen bootstrap:(NSString *)bootstrap {
    self = [super init];
    if (self) {
        _window = [window retain];
        _host = [wailscordPaymentPrivacyWebView(window) retain];
        _generation = generation;
        _handle = handle;
        _base = [base copy];
        _playerURL = [playerURL copy];
        _options = [options copy];
        _allowsFullscreen = fullscreen;
        _bootstrap = [bootstrap copy];
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(windowClosing:)
            name:NSWindowWillCloseNotification object:window];
    }
    return self;
}
- (BOOL)fullscreen {
    if (@available(macOS 13.0, *)) return _view.fullscreenState != WKFullscreenStateNotInFullscreen;
    return NO;
}
- (BOOL)authorized {
    return _handle && _host.window == _window && _host == wailscordPaymentPrivacyWebView(_window) &&
        wailscordPaymentSDKDocumentMatches(_window, _generation) && wailscordVideoEmbedAuthorized(_handle) &&
        (!_view || (_view.navigationDelegate == self && _view.UIDelegate == self &&
            ((_view.window == _window && _view.superview == _window.contentView) || [self fullscreen])));
}
- (void)close {
    if (!_handle) return;
    _handle = 0;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    _view.navigationDelegate = nil;
    _view.UIDelegate = nil;
    [_view.configuration.userContentController removeAllScriptMessageHandlers];
    [_view pauseAllMediaPlaybackWithCompletionHandler:nil];
    [_view closeAllMediaPresentationsWithCompletionHandler:nil];
    [_view stopLoading];
    [_view removeFromSuperview];
    [_view release];
    _view = nil;
}
- (void)fail {
    uintptr_t handle = _handle;
    if (!handle) return;
    [self close];
    wailscordVideoEmbedReceive(handle, NULL);
}
- (void)windowClosing:(NSNotification *)notification { [self fail]; }
- (void)dealloc {
    [_base release];
    [_playerURL release];
    [_options release];
    [_bootstrap release];
    [_host release];
    [_window release];
    [super dealloc];
}

- (void)install:(WKContentRuleList *)rules {
    if (!rules || ![self authorized]) { [self fail]; return; }
    WKWebViewConfiguration *config = [[[WKWebViewConfiguration alloc] init] autorelease];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    if (@available(macOS 12.3, *)) config.preferences.elementFullscreenEnabled = _allowsFullscreen;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    WKUserContentController *controller = config.userContentController;
    if (!wailscordAddPaymentPrivacyRules(controller)) { [self fail]; return; }
    [controller addContentRuleList:rules];
    [controller addScriptMessageHandler:self contentWorld:WKContentWorld.defaultClientWorld name:@"videoEmbed"];
    _view = [[WailscordActivityWebView alloc] initWithFrame:NSZeroRect configuration:config];
    _view.hidden = YES;
    _view.allowsLinkPreview = NO;
    _view.navigationDelegate = self;
    _view.UIDelegate = self;
    [_window.contentView addSubview:_view positioned:NSWindowAbove relativeTo:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(relayout:)
        name:NSViewFrameDidChangeNotification object:_host];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(relayout:)
        name:NSWindowDidChangeOcclusionStateNotification object:_window];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(relayout:)
        name:NSWindowDidMoveNotification object:_window];
    NSString *html = [NSString stringWithFormat:
        @"<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy "
         "content=\"default-src 'none'; frame-src %@; "
         "style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">"
         "<style>html,body,iframe{display:block;width:100%%;height:100%%;margin:0;border:0;overflow:hidden}</style><body>", _playerURL];
    if (![self authorized] || ![_view loadHTMLString:html baseURL:_base] || !_handle) { [self fail]; return; }
    wailscordVideoEmbedReceive(_handle, "installed");
}
- (void)compile:(NSString *)rules {
    NSString *identifier = [@"dev.wailscord.video-" stringByAppendingString:NSUUID.UUID.UUIDString];
    [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:identifier encodedContentRuleList:rules
        completionHandler:^(WKContentRuleList *compiled, NSError *error) {
            [WKContentRuleListStore.defaultStore removeContentRuleListForIdentifier:identifier completionHandler:^(NSError *ignored) {}];
            if (_handle) [self install:error ? nil : compiled];
        }];
}
- (void)startIfVisible {
    if (!_bootstrap || !_loaded || _view.hidden) return;
    NSString *origin = [@"https://" stringByAppendingString:_base.host];
    [_view callAsyncJavaScript:_bootstrap arguments:@{@"appOrigin": origin, @"playerURL": _playerURL,
        @"options": _options, @"fullscreen": @(_allowsFullscreen), @"autoplay": @(!_paused)}
        inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
            if (error || ![ok isEqual:@YES]) [self fail];
        }];
    [_bootstrap release];
    _bootstrap = nil;
}
- (BOOL)pause {
    if (![self authorized]) { [self fail]; return NO; }
    _paused = YES;
    if (!_bootstrap) {
        [_view pauseAllMediaPlaybackWithCompletionHandler:nil];
        [_view callAsyncJavaScript:@"window.pauseVideoEmbed();" arguments:@{} inFrame:nil
            inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id result, NSError *error) {
                if (error) [self fail];
            }];
    }
    return YES;
}
- (BOOL)onScreen:(NSRect)frame {
    if (!(_window.occlusionState & NSWindowOcclusionStateVisible)) return NO;
    NSRect rect = [_window convertRectToScreen:[_host convertRect:frame toView:nil]];
    CGFloat area = 0;
    for (NSScreen *screen in NSScreen.screens) {
        NSRect visible = NSIntersectionRect(rect, screen.frame);
        area += NSWidth(visible) * NSHeight(visible);
    }
    return area * 2 > NSWidth(rect) * NSHeight(rect);
}
- (BOOL)layout:(NSRect)bounds visible:(BOOL)visible {
    if (![self authorized]) { [self fail]; return NO; }
    _bounds = bounds;
    _visible = visible;
    if (visible && [self fullscreen]) return YES;
    NSRect host = _host.bounds;
    CGFloat y = _host.isFlipped ? NSMinY(bounds) : 1 - NSMaxY(bounds);
    NSRect frame = NSMakeRect(NSMinX(host) + NSMinX(bounds) * NSWidth(host), NSMinY(host) + y * NSHeight(host),
                              NSWidth(bounds) * NSWidth(host), NSHeight(bounds) * NSHeight(host));
    frame = NSIntersectionRect(frame, host);
    BOOL tiny = NSWidth(frame) < 200 || NSHeight(frame) < 200;
    if (!visible || tiny || !NSContainsRect(_host.visibleRect, frame) || [_host isHiddenOrHasHiddenAncestor] || ![self onScreen:frame]) {
        if (!_view.hidden) {
            _view.hidden = YES;
            if (![self pause]) return NO;
            [_view closeAllMediaPresentationsWithCompletionHandler:nil];
            [_view setAllMediaPlaybackSuspended:YES completionHandler:nil];
            _suspended = YES;
        }
        return !visible || !tiny;
    }
    _view.frame = [_window.contentView convertRect:frame fromView:_host];
    if (_view.hidden && !_suspended) {
        [self performSelector:@selector(fail) withObject:nil afterDelay:30];
    }
    _view.hidden = NO;
    if (_suspended) {
        [_view setAllMediaPlaybackSuspended:NO completionHandler:nil];
        _suspended = NO;
    }
    [self startIfVisible];
    return YES;
}
- (void)relayout:(NSNotification *)notification { [self layout:_bounds visible:_visible]; }

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    BOOL allowed = webView == _view && [self authorized] && action.targetFrame && !action.shouldPerformDownload;
    NSURL *url = action.request.URL;
    if (action.targetFrame.isMainFrame) {
        allowed = allowed && !_loaded && !_requested && [url isEqual:_base];
        if (allowed) _requested = YES;
    } else {
        allowed = allowed && _loaded && ([url.scheme isEqualToString:@"https"] ||
            [url.absoluteString isEqualToString:@"about:blank"] || [url.absoluteString isEqualToString:@"about:srcdoc"]);
    }
    decisionHandler(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)response
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
    BOOL allowed = webView == _view && [self authorized] && response.canShowMIMEType;
    if (response.isForMainFrame) allowed = allowed && !_loaded && [response.response.URL isEqual:_base];
    decisionHandler(allowed ? WKNavigationResponsePolicyAllow : WKNavigationResponsePolicyCancel);
}
- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    if (webView != _view || ![self authorized] || _loaded || ![webView.URL isEqual:_base]) { [self fail]; return; }
    _loaded = YES;
    [self startIfVisible];
}
- (void)webView:(WKWebView *)webView didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error { [self fail]; }
- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error { [self fail]; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView { [self fail]; }
- (void)webViewDidClose:(WKWebView *)webView { [self fail]; }
- (WKWebView *)webView:(WKWebView *)webView createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features { return nil; }
- (void)webView:(WKWebView *)webView runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))completionHandler { completionHandler(nil); }
- (void)webView:(WKWebView *)webView requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
    initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type
    decisionHandler:(void (^)(WKPermissionDecision))decisionHandler API_AVAILABLE(macos(12.0)) { decisionHandler(WKPermissionDecisionDeny); }
- (void)webView:(WKWebView *)webView requestGeolocationPermissionForOrigin:(WKSecurityOrigin *)origin
    initiatedByFrame:(WKFrameInfo *)frame decisionHandler:(void (^)(WKPermissionDecision))decisionHandler API_AVAILABLE(macos(27.0)) {
    decisionHandler(WKPermissionDecisionDeny);
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (message.webView != _view || !message.frameInfo.isMainFrame || message.world != WKContentWorld.defaultClientWorld ||
        ![message.body isKindOfClass:NSString.class]) return;
    NSString *event = message.body;
    if (![self authorized] || ![_view.URL isEqual:_base] || [event isEqualToString:@"failed"]) { [self fail]; return; }
    if (_view.hidden && [event isEqualToString:@"playing"]) return;
    if ([event isEqualToString:@"ready"]) [NSObject cancelPreviousPerformRequestsWithTarget:self];
    else if (![event isEqualToString:@"playing"] && ![event isEqualToString:@"paused"] && ![event isEqualToString:@"ended"]) return;
    if (!wailscordVideoEmbedReceive(_handle, (char *)event.UTF8String)) [self fail];
}
@end

void *wailscordNewVideoEmbed(void *window, uint64_t generation, uintptr_t handle, const char *playerURL,
                          const char *options, bool fullscreen, const char *rules, const char *bootstrap) {
    @autoreleasepool {
        if (!wailscordPaymentSDKDocumentMatches(window, generation) || !wailscordVideoEmbedAuthorized(handle)) return NULL;
        NSString *identifier = NSBundle.mainBundle.bundleIdentifier.lowercaseString;
        if (!identifier.length) return NULL;
        NSURL *base = [NSURL URLWithString:[NSString stringWithFormat:@"https://%@/", identifier]];
        if (![base.host isEqualToString:identifier]) return NULL;
        WailscordVideoEmbed *player = [[WailscordVideoEmbed alloc] initWithWindow:window generation:generation handle:handle
            base:base playerURL:[NSString stringWithUTF8String:playerURL] options:[NSString stringWithUTF8String:options]
            fullscreen:fullscreen bootstrap:[NSString stringWithUTF8String:bootstrap]];
        [player compile:[NSString stringWithUTF8String:rules]];
        return player;
    }
}
void wailscordCloseVideoEmbed(void *view) {
    @autoreleasepool { [(WailscordVideoEmbed *)view close]; [(WailscordVideoEmbed *)view release]; }
}
bool wailscordLayoutVideoEmbed(void *view, double left, double top, double width, double height, bool visible) {
    @autoreleasepool { return [(WailscordVideoEmbed *)view layout:NSMakeRect(left, top, width, height) visible:visible]; }
}
bool wailscordPauseVideoEmbed(void *view) {
    @autoreleasepool { return [(WailscordVideoEmbed *)view pause]; }
}
