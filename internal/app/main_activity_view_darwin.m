#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import "_cgo_export.h"

extern WKWebView *wailscordPaymentPrivacyWebView(void *nativeWindow);
extern bool wailscordPaymentSDKDocumentMatches(void *nativeWindow, uint64_t generation);
extern bool wailscordAddPaymentPrivacyRules(WKUserContentController *controller);

@interface WailscordActivityWebView : WKWebView
@end

@implementation WailscordActivityWebView
- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)sender { return NSDragOperationNone; }
- (NSDragOperation)draggingUpdated:(id<NSDraggingInfo>)sender { return NSDragOperationNone; }
- (BOOL)performDragOperation:(id<NSDraggingInfo>)sender { return NO; }
- (void)willOpenMenu:(NSMenu *)menu withEvent:(NSEvent *)event { [menu removeAllItems]; }
@end

@interface WailscordMainActivity : NSObject <WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSWindowDelegate> {
    NSWindow *_window;
    NSWindow *_popout;
    WKWebView *_host;
    WKWebView *_view;
    uint64_t _generation;
    uintptr_t _handle;
    NSString *_origin;
    NSString *_guestURL;
    NSString *_bootstrap;
    NSUInteger _limit;
    NSUInteger _pendingBytes;
    NSRect _bounds;
    BOOL _visible;
    BOOL _muted;
    BOOL _passive;
    BOOL _switchingInput;
    BOOL _hasTooltip;
    NSUInteger _inputRevision;
    BOOL _started;
    BOOL _mainRequested;
    BOOL _bootstrapped;
    BOOL _guestRequested;
    BOOL _guestAccepted;
    BOOL _loaded;
}
- (instancetype)initWithWindow:(NSWindow *)window generation:(uint64_t)generation handle:(uintptr_t)handle
    origin:(NSString *)origin url:(NSString *)url bootstrap:(NSString *)bootstrap limit:(NSUInteger)limit;
- (void)compile:(NSString *)rules;
- (void)close;
- (void)fail;
- (BOOL)layout:(NSRect)bounds visible:(BOOL)visible passive:(BOOL)passive muted:(BOOL)muted;
- (BOOL)popOut:(BOOL)popped title:(NSString *)title;
- (BOOL)post:(const void *)bytes length:(NSUInteger)length budget:(NSUInteger)budget tooltip:(BOOL)tooltip;
@end

@implementation WailscordMainActivity
- (instancetype)initWithWindow:(NSWindow *)window generation:(uint64_t)generation handle:(uintptr_t)handle
    origin:(NSString *)origin url:(NSString *)url bootstrap:(NSString *)bootstrap limit:(NSUInteger)limit {
    self = [super init];
    if (self) {
        _window = [window retain];
        _host = [wailscordPaymentPrivacyWebView(window) retain];
        _generation = generation;
        _muted = YES;
        _handle = handle;
        _origin = [origin copy];
        _guestURL = [url copy];
        _bootstrap = [bootstrap copy];
        _limit = limit;
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(windowClosing:)
            name:NSWindowWillCloseNotification object:window];
    }
    return self;
}
- (BOOL)authorized {
    return _handle && _host.window == _window && _host == wailscordPaymentPrivacyWebView(_window) &&
        wailscordPaymentSDKDocumentMatches(_window, _generation) && wailscordMainActivityAuthorized(_handle) &&
        (!_view || (_view.window == (_popout ?: _window) && _view.superview == (_popout ?: _window).contentView &&
                    _view.navigationDelegate == self && _view.UIDelegate == self));
}
- (void)close {
    if (!_handle) return;
    _handle = 0;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    _view.navigationDelegate = nil;
    _view.UIDelegate = nil;
    [_view.configuration.userContentController removeAllScriptMessageHandlers];
    [_view stopLoading];
    [_view removeFromSuperview];
    [_view release];
    _view = nil;
    [self closePopout];
}
- (void)closePopout {
    NSWindow *popout = _popout;
    _popout = nil;
    popout.delegate = nil;
    [popout close];
    [popout release];
}
- (BOOL)popOut:(BOOL)popped title:(NSString *)title {
    if (![self authorized] || !_view) { [self fail]; return NO; }
    if (popped == (_popout != nil)) return YES;
    _view.hidden = YES;
    [_view removeFromSuperview];
    if (!popped) {
        _view.autoresizingMask = NSViewNotSizable;
        [_window.contentView addSubview:_view positioned:NSWindowAbove relativeTo:nil];
        [self closePopout];
        return YES;
    }
    NSRect screen = (_window.screen ?: NSScreen.mainScreen).visibleFrame;
    CGFloat width = MIN(NSWidth(screen), 960), height = MIN(NSHeight(screen), 640);
    NSRect rect = NSMakeRect(NSMidX(_window.frame) - width / 2, NSMidY(_window.frame) - height / 2, width, height);
    _popout = [[NSWindow alloc] initWithContentRect:rect styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
        NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    _popout.releasedWhenClosed = NO;
    _popout.contentMinSize = NSMakeSize(320, 240);
    _popout.title = title;
    _popout.backgroundColor = NSColor.blackColor;
    _popout.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
    _popout.delegate = self;
    [_popout setFrame:[_popout constrainFrameRect:_popout.frame toScreen:_window.screen] display:NO];
    _view.frame = _popout.contentView.bounds;
    _view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [_popout.contentView addSubview:_view];
    [_popout makeKeyAndOrderFront:nil];
    return YES;
}
- (BOOL)windowShouldClose:(NSWindow *)sender {
    if (sender != _popout || ![self popOut:NO title:nil]) return NO;
    _visible = NO;
    if (!wailscordMainActivityReceive(_handle, "popin")) [self fail];
    return NO;
}
- (void)fail {
    uintptr_t handle = _handle;
    if (!handle) return;
    [self close];
    if (_started) wailscordMainActivityReceive(handle, NULL);
    else wailscordMainActivityReady(handle, false);
}
- (void)windowClosing:(NSNotification *)notification { [self fail]; }
- (void)dealloc {
    [_origin release];
    [_guestURL release];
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
    WKUserContentController *controller = config.userContentController;
    if (!wailscordAddPaymentPrivacyRules(controller)) { [self fail]; return; }
    [controller addContentRuleList:rules];
    [controller addScriptMessageHandler:self contentWorld:WKContentWorld.defaultClientWorld name:@"activity"];
    NSRect frame = [_window.contentView convertRect:_host.bounds fromView:_host];
    _view = [[WailscordActivityWebView alloc] initWithFrame:frame configuration:config];
    _view.hidden = YES;
    _view.allowsLinkPreview = NO;
    _view.UIDelegate = self;
    _view.navigationDelegate = self;
    [_window.contentView addSubview:_view positioned:NSWindowAbove relativeTo:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(hostResized:)
        name:NSViewFrameDidChangeNotification object:_host];
    if (![self authorized]) { [self fail]; return; }
    NSString *html = [NSString stringWithFormat:
        @"<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy "
         "content=\"default-src 'none'; frame-src %@; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">"
         "<style>html,body,iframe{display:block;width:100%%;height:100%%;margin:0;border:0;overflow:hidden}</style><body>", _origin];
    if (![_view loadHTMLString:html baseURL:nil] || !_handle) { [self fail]; return; }
    _started = YES;
    wailscordMainActivityReady(_handle, true);
    [self performSelector:@selector(fail) withObject:nil afterDelay:30];
}
- (void)compile:(NSString *)rules {
    NSString *identifier = [@"dev.wailscord.activity-" stringByAppendingString:NSUUID.UUID.UUIDString];
    [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:identifier encodedContentRuleList:rules
        completionHandler:^(WKContentRuleList *compiled, NSError *error) {
            [WKContentRuleListStore.defaultStore removeContentRuleListForIdentifier:identifier completionHandler:^(NSError *ignored) {}];
            if (_handle) [self install:error ? nil : compiled];
        }];
}

- (BOOL)layout:(NSRect)bounds visible:(BOOL)visible passive:(BOOL)passive muted:(BOOL)muted {
    if (![self authorized]) { [self fail]; return NO; }
    _bounds = bounds;
    _visible = visible;
    if (_muted != muted) {
        _muted = muted;
        if (_bootstrapped) {
            [_view callAsyncJavaScript:@"return window.setActivityMuted(muted);" arguments:@{@"muted": @(muted)}
                inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
                    if (error || ![ok isEqual:@YES]) [self fail];
                }];
        }
    }
    if (!visible && _hasTooltip) {
        _hasTooltip = NO;
        [_view callAsyncJavaScript:@"return window.setActivityTooltip(null);" arguments:@{}
            inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
                if (error || ![ok isEqual:@YES]) [self fail];
            }];
    }
    if (_passive != passive) {
        _passive = passive;
        _switchingInput = YES;
        NSUInteger revision = ++_inputRevision;
        _view.hidden = YES;
        [_view callAsyncJavaScript:@"return window.setActivityPassive(passive);" arguments:@{@"passive": @(passive)}
            inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
                if (!_handle || revision != _inputRevision) return;
                if (error || ![ok isEqual:@YES]) { [self fail]; return; }
                _switchingInput = NO;
                [self layout:_bounds visible:_visible passive:_passive muted:_muted];
            }];
    }
    if (_switchingInput) return YES;
    if (_popout) {
        if (!visible && !_view.hidden) [_window makeKeyAndOrderFront:nil];
        _view.hidden = !visible;
        return YES;
    }
    NSRect host = _host.bounds;
    CGFloat x = NSMinX(bounds), y = NSMinY(bounds), w = NSWidth(bounds), h = NSHeight(bounds);
    if (!visible || NSIsEmptyRect(host)) {
        _view.hidden = YES;
        return YES;
    }
    if (!_host.isFlipped) y = 1 - y - h;
    NSRect frame = NSMakeRect(NSMinX(host) + x * NSWidth(host), NSMinY(host) + y * NSHeight(host),
                              w * NSWidth(host), h * NSHeight(host));
    frame = NSIntersectionRect(frame, host);
    _view.frame = [_view.superview convertRect:frame fromView:_host];
    _view.hidden = NSIsEmptyRect(frame);
    return YES;
}
- (void)hostResized:(NSNotification *)notification { [self layout:_bounds visible:_visible passive:_passive muted:_muted]; }

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    if (!action.targetFrame || action.shouldPerformDownload) { decisionHandler(WKNavigationActionPolicyCancel); return; }
    NSURL *url = action.request.URL;
    BOOL allowed = webView == _view && [self authorized];
    if (action.targetFrame.isMainFrame) {
        allowed = allowed && !_mainRequested && [url.absoluteString isEqualToString:@"about:blank"];
        if (allowed) _mainRequested = YES;
    } else if (!_guestRequested) {
        allowed = allowed && _bootstrapped && [action.request.HTTPMethod isEqualToString:@"GET"] &&
            [url.absoluteString isEqualToString:_guestURL];
        if (allowed) _guestRequested = YES;
    } else {
        allowed = allowed && _guestAccepted && action.navigationType != WKNavigationTypeReload &&
            [url.absoluteString hasPrefix:[_guestURL stringByAppendingString:@"#"]];
    }
    decisionHandler(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
    if (!allowed) [self fail];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)response
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
    BOOL allowed = webView == _view && [self authorized] && response.canShowMIMEType;
    if (response.isForMainFrame) {
        allowed = allowed && !_bootstrapped && [response.response.URL.absoluteString isEqualToString:@"about:blank"];
    } else {
        NSHTTPURLResponse *http = [response.response isKindOfClass:NSHTTPURLResponse.class] ? (NSHTTPURLResponse *)response.response : nil;
        NSURLComponents *expected = [NSURLComponents componentsWithString:_guestURL];
        expected.fragment = nil;
        allowed = allowed && _guestRequested && !_guestAccepted && [http.URL.absoluteString isEqualToString:expected.URL.absoluteString] &&
            http.statusCode >= 200 && http.statusCode < 300 && [http.MIMEType isEqualToString:@"text/html"];
        if (allowed) _guestAccepted = YES;
    }
    decisionHandler(allowed ? WKNavigationResponsePolicyAllow : WKNavigationResponsePolicyCancel);
    if (!allowed) [self fail];
}
- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    if (webView != _view || ![self authorized] || _bootstrapped || ![webView.URL.absoluteString isEqualToString:@"about:blank"]) {
        [self fail];
        return;
    }
    _bootstrapped = YES;
    [webView callAsyncJavaScript:_bootstrap arguments:@{@"guestOrigin": _origin, @"guestURL": _guestURL, @"limit": @(_limit), @"muted": @(_muted)}
        inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
            if (error || ![ok isEqual:@YES]) [self fail];
        }];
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

- (BOOL)liveFrame {
    return _guestAccepted && [self authorized] && [_view.URL.absoluteString isEqualToString:@"about:blank"];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (message.webView != _view || !message.frameInfo.isMainFrame || message.world != WKContentWorld.defaultClientWorld) return;
    if (![self liveFrame]) { [self fail]; return; }
    if ([message.body isKindOfClass:NSDictionary.class]) {
        NSDictionary *envelope = message.body;
        NSString *manifest = envelope[@"manifest"];
        NSArray *files = envelope[@"files"];
        if (![manifest isKindOfClass:NSString.class] || [manifest lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > _limit ||
            ![files isKindOfClass:NSArray.class] || !files.count || files.count > 10) return;
        if (!_visible || _passive || _switchingInput) {
            if (!wailscordMainActivityReceive(_handle, (char *)manifest.UTF8String)) [self fail];
            return;
        }
        char *data[10];
        for (NSUInteger i = 0; i < files.count; ++i) {
            NSString *file = files[i];
            if (![file isKindOfClass:NSString.class] || !file.length || file.length > 14000000 ||
                ![file canBeConvertedToEncoding:NSASCIIStringEncoding]) return;
            data[i] = (char *)file.UTF8String;
            if (!data[i] || strlen(data[i]) != file.length) return;
        }
        if (!wailscordMainActivityShare(_handle, (char *)manifest.UTF8String, data, (int)files.count)) [self fail];
        return;
    }
    if (![message.body isKindOfClass:NSString.class]) return;
    NSString *packet = message.body;
    if ([packet isEqualToString:@"failed"]) { [self fail]; return; }
    if ([packet isEqualToString:@"expand"]) {
        if (!_passive || !_visible || _switchingInput) return;
    } else if ([packet isEqualToString:@"loaded"]) {
        if (_loaded) { [self fail]; return; }
        _loaded = YES;
        [NSObject cancelPreviousPerformRequestsWithTarget:self];
    } else if (![packet isEqualToString:@"audible"] && ![packet isEqualToString:@"silent"] &&
               (![packet hasPrefix:@"["] || [packet lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > _limit)) return;
    if (!wailscordMainActivityReceive(_handle, (char *)packet.UTF8String)) [self fail];
}
- (BOOL)post:(const void *)bytes length:(NSUInteger)length budget:(NSUInteger)budget tooltip:(BOOL)tooltip {
    if (![self liveFrame] || length > budget - _pendingBytes) { [self fail]; return NO; }
    NSString *packet = [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding];
    if (!packet) { [self fail]; return NO; }
    _pendingBytes += length;
    if (tooltip) _hasTooltip = ![packet isEqualToString:@"null"];
    NSString *source = tooltip ? @"return window.setActivityTooltip(packet);" : @"return window.postToActivity(packet);";
    [_view callAsyncJavaScript:source arguments:@{@"packet": packet}
        inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id ok, NSError *error) {
            _pendingBytes -= length;
            if (error || ![ok isEqual:@YES]) [self fail];
        }];
    [packet release];
    return YES;
}
@end

void *wailscordNewMainActivity(void *window, uint64_t generation, uintptr_t handle, const char *origin, const char *url,
                              const char *rules, const char *bootstrap, size_t limit) {
    @autoreleasepool {
        if (!wailscordPaymentSDKDocumentMatches(window, generation) || !wailscordMainActivityAuthorized(handle)) return NULL;
        WailscordMainActivity *activity = [[WailscordMainActivity alloc] initWithWindow:window generation:generation handle:handle
            origin:[NSString stringWithUTF8String:origin] url:[NSString stringWithUTF8String:url]
            bootstrap:[NSString stringWithUTF8String:bootstrap] limit:limit];
        [activity compile:[NSString stringWithUTF8String:rules]];
        return activity;
    }
}

void wailscordCloseMainActivity(void *view) {
    @autoreleasepool { [(WailscordMainActivity *)view close]; [(WailscordMainActivity *)view release]; }
}

bool wailscordLayoutMainActivity(void *view, double left, double top, double width, double height, bool visible, bool passive, bool muted) {
    @autoreleasepool { return [(WailscordMainActivity *)view layout:NSMakeRect(left, top, width, height) visible:visible passive:passive muted:muted]; }
}

bool wailscordPopOutMainActivity(void *view, bool popped, const char *title) {
    @autoreleasepool { return [(WailscordMainActivity *)view popOut:popped title:[NSString stringWithUTF8String:title] ?: @"Wailscord"]; }
}

bool wailscordPostMainActivity(void *view, const void *packet, size_t length, size_t budget, bool tooltip) {
    @autoreleasepool { return [(WailscordMainActivity *)view post:packet length:length budget:budget tooltip:tooltip]; }
}
