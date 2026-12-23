#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <dispatch/dispatch.h>
#import <objc/runtime.h>
#import "_cgo_export.h"

extern WKWebView *wailscordPaymentPrivacyWebView(void *nativeWindow);
extern bool wailscordAddPaymentPrivacyRules(WKUserContentController *controller);
extern bool wailscordRestrictPaymentSDKBridge(void *nativeWindow);
extern WKWebView *wailscordCreateCallWindow(WKWebView *, WKWebViewConfiguration *, WKWindowFeatures *, NSMutableSet *);
extern void wailscordPrepareCallWindowRules(void);

static char wailscordPaymentPopupHostKey;
static NSMapTable<NSNumber *, id> *wailscordPaymentNativeHosts;
static NSMapTable<NSNumber *, id> *wailscordPaymentDocumentObservers;
static uint64_t wailscordNextPaymentDocumentGeneration;

static NSInteger wailscordPaymentOriginPort(NSURL *url) {
    if (url.port) return url.port.integerValue;
    if ([url.scheme.lowercaseString isEqualToString:@"https"]) return 443;
    if ([url.scheme.lowercaseString isEqualToString:@"http"]) return 80;
    return 0;
}

static BOOL wailscordPaymentSameOrigin(NSURL *first, NSURL *second) {
    return first.scheme.length && first.host.length && second.scheme.length && second.host.length &&
        [first.scheme.lowercaseString isEqualToString:second.scheme.lowercaseString] &&
        [first.host.lowercaseString isEqualToString:second.host.lowercaseString] &&
        wailscordPaymentOriginPort(first) == wailscordPaymentOriginPort(second);
}

static BOOL wailscordPaymentFrameOrigin(WKFrameInfo *frame, NSURL *url) {
    WKSecurityOrigin *origin = frame.securityOrigin;
    NSInteger port = origin.port;
    if (!port) port = [origin.protocol isEqualToString:@"https"] ? 443 : ([origin.protocol isEqualToString:@"http"] ? 80 : 0);
    return [origin.protocol.lowercaseString isEqualToString:url.scheme.lowercaseString] &&
        [origin.host.lowercaseString isEqualToString:url.host.lowercaseString] && port == wailscordPaymentOriginPort(url);
}

@class WailscordPaymentPopupWindow;

@interface WailscordPaymentNativeLease : NSObject {
@public
    uintptr_t authorization;
    NSURL *documentURL;
    WKContentRuleList *isolationRules;
    WKContentRuleList *childRules;
    BOOL popupEnabled;
    NSMutableSet<WailscordPaymentPopupWindow *> *popups;
}
- (BOOL)isAuthorized;
- (void)closePopups;
@end

@interface WailscordPaymentPopupHost : NSObject <WKUIDelegate, WKNavigationDelegate> {
    WKWebView *_webView;
    id<WKUIDelegate> _original;
    id<WKNavigationDelegate> _originalNavigation;
    NSURL *_parentURL;
    NSMutableDictionary<NSNumber *, WailscordPaymentNativeLease *> *_leases;
    NSMutableDictionary<NSNumber *, WailscordPaymentNativeLease *> *_retired;
    NSMutableSet<NSNumber *> *_documentObservers;
    NSMutableSet *_callWindows;
    BOOL _mainNavigationInProgress;
    uint64_t _documentGeneration;
}
- (instancetype)initWithWebView:(WKWebView *)webView;
- (BOOL)matchesWebView:(WKWebView *)webView parent:(NSURL *)parent;
- (uint64_t)documentGeneration;
- (void)observeDocument:(uintptr_t)observer;
- (void)releaseDocument:(uintptr_t)observer;
- (void)invalidateDocuments;
- (void)addLease:(WailscordPaymentNativeLease *)lease;
- (BOOL)configure:(uintptr_t)authorization;
- (void)revoke:(uintptr_t)authorization;
- (void)revokeAll;
- (void)releaseRetired;
- (BOOL)allowsMainNavigation:(WKNavigationAction *)action;
@end

@interface WailscordPaymentPopupWindow : NSObject <WKUIDelegate, WKNavigationDelegate, NSWindowDelegate> {
    WailscordPaymentNativeLease *_lease;
    NSWindow *_window;
    WKWebView *_webView;
}
- (instancetype)initWithLease:(WailscordPaymentNativeLease *)lease parent:(WKWebView *)parent
               configuration:(WKWebViewConfiguration *)configuration features:(WKWindowFeatures *)features;
- (WKWebView *)webView;
- (void)show;
- (void)close;
@end

@implementation WailscordPaymentNativeLease
- (instancetype)init {
    self = [super init];
    if (self) popups = [[NSMutableSet alloc] init];
    return self;
}
- (BOOL)isAuthorized { return authorization && wailscordPaymentSDKAuthorized(authorization); }
- (void)closePopups {
    NSSet *children = [popups copy];
    for (WailscordPaymentPopupWindow *child in children) [child close];
    [children release];
}
- (void)dealloc {
    [documentURL release];
    [isolationRules release];
    [childRules release];
    [popups release];
    [super dealloc];
}
@end

@implementation WailscordPaymentPopupHost
- (instancetype)initWithWebView:(WKWebView *)webView {
    self = [super init];
    if (self) {
        _webView = webView;
        _original = [webView.UIDelegate retain];
        _originalNavigation = [webView.navigationDelegate retain];
        _parentURL = [webView.URL copy];
        _leases = [[NSMutableDictionary alloc] init];
        _retired = [[NSMutableDictionary alloc] init];
        _documentObservers = [[NSMutableSet alloc] init];
        _documentGeneration = ++wailscordNextPaymentDocumentGeneration;
    }
    return self;
}
- (BOOL)matchesWebView:(WKWebView *)webView parent:(NSURL *)parent {
    return !_mainNavigationInProgress && webView == _webView && webView.UIDelegate == self && webView.navigationDelegate == self &&
        wailscordPaymentSameOrigin(_parentURL, parent) && wailscordPaymentSameOrigin(_parentURL, webView.URL);
}
- (uint64_t)documentGeneration { return _documentGeneration; }
- (void)observeDocument:(uintptr_t)observer {
    NSNumber *key = @(observer);
    [_documentObservers addObject:key];
    if (!wailscordPaymentDocumentObservers) wailscordPaymentDocumentObservers = [[NSMapTable strongToWeakObjectsMapTable] retain];
    [wailscordPaymentDocumentObservers setObject:self forKey:key];
}
- (void)releaseDocument:(uintptr_t)observer {
    NSNumber *key = @(observer);
    if (![_documentObservers containsObject:key]) return;
    [_documentObservers removeObject:key];
    if (!_documentObservers.count) for (id popup in _callWindows.allObjects) [popup close];
    [wailscordPaymentDocumentObservers removeObjectForKey:key];
    wailscordPaymentSDKDocumentInvalidated(observer);
}
- (void)invalidateDocuments {
    NSArray *keys = [_documentObservers.allObjects copy];
    for (NSNumber *key in keys) [self releaseDocument:key.unsignedLongLongValue];
    [keys release];
}
- (void)addLease:(WailscordPaymentNativeLease *)lease {
    NSNumber *key = @(lease->authorization);
    [_webView.configuration.userContentController addContentRuleList:lease->isolationRules];
    _leases[key] = lease;
    [wailscordPaymentNativeHosts setObject:self forKey:key];
}
- (BOOL)configure:(uintptr_t)authorization {
    WailscordPaymentNativeLease *lease = _leases[@(authorization)];
    if (_mainNavigationInProgress || !lease || ![lease isAuthorized] || !wailscordPaymentSameOrigin(_parentURL, _webView.URL)) return NO;
    lease->popupEnabled = YES;
    return YES;
}
- (void)revoke:(uintptr_t)authorization {
    NSNumber *key = @(authorization);
    WailscordPaymentNativeLease *lease = [_leases[key] retain];
    if (!lease) return;
    lease->authorization = 0;
    lease->popupEnabled = NO;
    [lease closePopups];
    [_leases removeObjectForKey:key];
    [wailscordPaymentNativeHosts removeObjectForKey:key];
    if (!_webView) {
        wailscordPaymentSDKRelease(authorization);
        [lease release];
        return;
    }
    _retired[key] = lease;
    WKUserContentController *controller = _webView.configuration.userContentController;
    WKContentRuleList *rules = lease->isolationRules;
    NSData *encoded = [NSJSONSerialization dataWithJSONObject:@[lease->documentURL.absoluteString] options:0 error:nil];
    NSString *urls = [[[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding] autorelease];
    NSString *script = [NSString stringWithFormat:
        @"for(const f of document.querySelectorAll('iframe')){if(%@.includes(f.src)){f.src='about:blank';f.remove();}}", urls];
    if (@available(macOS 11.0, *)) {
        [_webView evaluateJavaScript:script inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
            completionHandler:^(id result, NSError *error) {
                if (!error) {
                    [controller removeContentRuleList:rules];
                    if (_retired[key]) {
                        [_retired removeObjectForKey:key];
                        wailscordPaymentSDKRelease(authorization);
                    }
                }
            }];
    }
    [lease release];
}
- (void)revokeAll {
    NSArray *keys = [_leases.allKeys copy];
    for (NSNumber *key in keys) {
        wailscordPaymentSDKInvalidate(key.unsignedLongLongValue);
        [self revoke:key.unsignedLongLongValue];
    }
    [keys release];
}
- (void)releaseRetired {
    NSArray *keys = [_retired.allKeys copy];
    for (NSNumber *key in keys) {
        WailscordPaymentNativeLease *lease = _retired[key];
        [_webView.configuration.userContentController removeContentRuleList:lease->isolationRules];
        [_retired removeObjectForKey:key];
        wailscordPaymentSDKRelease(key.unsignedLongLongValue);
    }
    [keys release];
}
- (void)webView:(WKWebView *)webView didStartProvisionalNavigation:(WKNavigation *)navigation {
    _documentGeneration = ++wailscordNextPaymentDocumentGeneration;
    _mainNavigationInProgress = YES;
    [self invalidateDocuments];
    [self revokeAll];
    if ([_originalNavigation respondsToSelector:_cmd]) [_originalNavigation webView:webView didStartProvisionalNavigation:navigation];
}
- (void)webView:(WKWebView *)webView didCommitNavigation:(WKNavigation *)navigation {
    [self invalidateDocuments];
    [self revokeAll];
    [self releaseRetired];
    _mainNavigationInProgress = NO;
    if ([_originalNavigation respondsToSelector:_cmd]) [_originalNavigation webView:webView didCommitNavigation:navigation];
}
- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    _mainNavigationInProgress = NO;
    if ([_originalNavigation respondsToSelector:_cmd]) [_originalNavigation webView:webView didFailProvisionalNavigation:navigation withError:error];
}
- (void)webView:(WKWebView *)webView didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    _mainNavigationInProgress = NO;
    if ([_originalNavigation respondsToSelector:_cmd]) [_originalNavigation webView:webView didFailNavigation:navigation withError:error];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    _documentGeneration = ++wailscordNextPaymentDocumentGeneration;
    _mainNavigationInProgress = YES;
    [self invalidateDocuments];
    [self revokeAll];
    [self releaseRetired];
    if ([_originalNavigation respondsToSelector:_cmd]) [_originalNavigation webViewWebContentProcessDidTerminate:webView];
}
- (BOOL)respondsToSelector:(SEL)selector {
    return [super respondsToSelector:selector] || [_original respondsToSelector:selector] ||
        [_originalNavigation respondsToSelector:selector];
}
- (id)forwardingTargetForSelector:(SEL)selector {
    if ([_original respondsToSelector:selector]) return _original;
    if ([_originalNavigation respondsToSelector:selector]) return _originalNavigation;
    return [super forwardingTargetForSelector:selector];
}
- (BOOL)allowsMainNavigation:(WKNavigationAction *)action {
    if (action.targetFrame.isMainFrame) {
        return action.sourceFrame.isMainFrame && action.sourceFrame.webView == _webView &&
            wailscordPaymentSameOrigin(_parentURL, action.sourceFrame.request.URL) &&
            wailscordPaymentSameOrigin(_parentURL, action.request.URL);
    }
    NSURL *url = action.request.URL;
    if (!action.sourceFrame.isMainFrame) {
        for (WailscordPaymentNativeLease *lease in _leases.allValues) {
            if ([action.targetFrame.request.URL.absoluteString isEqualToString:lease->documentURL.absoluteString]) return NO;
        }
        for (WailscordPaymentNativeLease *lease in _retired.allValues) {
            if ([action.targetFrame.request.URL.absoluteString isEqualToString:lease->documentURL.absoluteString]) return NO;
        }
    }
    if ([url.scheme.lowercaseString isEqualToString:@"wails"] || wailscordPaymentSameOrigin(_parentURL, url)) {
        return action.sourceFrame.isMainFrame && action.sourceFrame.webView == _webView &&
            wailscordPaymentSameOrigin(action.sourceFrame.request.URL, _parentURL);
    }
    if ([url.scheme.lowercaseString isEqualToString:@"http"] && [url.host isEqualToString:@"127.0.0.1"]) {
        for (WailscordPaymentNativeLease *lease in _leases.allValues) {
            if ([lease isAuthorized] && [url.absoluteString isEqualToString:lease->documentURL.absoluteString] &&
                ((action.sourceFrame.isMainFrame && action.sourceFrame.webView == _webView &&
                  wailscordPaymentSameOrigin(action.sourceFrame.request.URL, _parentURL)) ||
                 [action.sourceFrame.request.URL.absoluteString isEqualToString:lease->documentURL.absoluteString])) return YES;
        }
        return NO;
    }
    if (!action.sourceFrame.isMainFrame) {
        return [url.scheme.lowercaseString isEqualToString:@"https"] ||
            [url.absoluteString isEqualToString:@"about:blank"] || [url.absoluteString isEqualToString:@"about:srcdoc"];
    }
    return YES;
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    if (![self allowsMainNavigation:action]) decisionHandler(WKNavigationActionPolicyCancel);
    else if ([_originalNavigation respondsToSelector:_cmd])
        [_originalNavigation webView:webView decidePolicyForNavigationAction:action decisionHandler:decisionHandler];
    else decisionHandler(WKNavigationActionPolicyAllow);
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    preferences:(WKWebpagePreferences *)preferences
    decisionHandler:(void (^)(WKNavigationActionPolicy, WKWebpagePreferences *))decisionHandler API_AVAILABLE(macos(10.15)) {
    if (![self allowsMainNavigation:action]) decisionHandler(WKNavigationActionPolicyCancel, preferences);
    else if ([_originalNavigation respondsToSelector:_cmd])
        [_originalNavigation webView:webView decidePolicyForNavigationAction:action preferences:preferences decisionHandler:decisionHandler];
    else if ([_originalNavigation respondsToSelector:@selector(webView:decidePolicyForNavigationAction:decisionHandler:)])
        [_originalNavigation webView:webView decidePolicyForNavigationAction:action
            decisionHandler:^(WKNavigationActionPolicy policy) { decisionHandler(policy, preferences); }];
    else decisionHandler(WKNavigationActionPolicyAllow, preferences);
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)response
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
    if ((response.isForMainFrame && !wailscordPaymentSameOrigin(_parentURL, response.response.URL)) ||
        (!response.isForMainFrame && !response.canShowMIMEType))
        decisionHandler(WKNavigationResponsePolicyCancel);
    else if ([_originalNavigation respondsToSelector:_cmd])
        [_originalNavigation webView:webView decidePolicyForNavigationResponse:response decisionHandler:decisionHandler];
    else decisionHandler(WKNavigationResponsePolicyAllow);
}
- (WKWebView *)webView:(WKWebView *)webView createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
    if (action.sourceFrame.isMainFrame) {
        WKSecurityOrigin *origin = action.sourceFrame.securityOrigin;
        BOOL opaqueLocal = origin && !origin.protocol.length && !origin.host.length && !origin.port &&
            [_parentURL.scheme isEqualToString:@"wails"] && [_parentURL.host isEqualToString:@"localhost"];
        if (!_documentObservers.count || action.sourceFrame.webView != webView || action.targetFrame ||
            ![self matchesWebView:webView parent:action.sourceFrame.request.URL] ||
            (!opaqueLocal && !wailscordPaymentFrameOrigin(action.sourceFrame, _parentURL)) ||
            ![action.request.URL.absoluteString isEqualToString:@"about:blank"] || !features.width || !features.height) return nil;
        if (!_callWindows) _callWindows = [[NSMutableSet alloc] init];
        return wailscordCreateCallWindow(webView, configuration, features, _callWindows);
    }
    if (webView != _webView || action.sourceFrame.webView != webView || action.targetFrame ||
        !wailscordPaymentSameOrigin(_parentURL, webView.URL) ||
        !wailscordPaymentPopupURLAllowed((char *)action.request.URL.absoluteString.UTF8String, true)) return nil;
    WailscordPaymentNativeLease *authorized = nil;
    for (WailscordPaymentNativeLease *lease in _leases.allValues) {
        if (lease->popupEnabled && [lease isAuthorized] && !lease->popups.count &&
            [lease->documentURL.absoluteString isEqualToString:action.sourceFrame.request.URL.absoluteString] &&
            wailscordPaymentFrameOrigin(action.sourceFrame, lease->documentURL)) { authorized = lease; break; }
    }
    if (!authorized) return nil;

    WKUserContentController *controller = [[WKUserContentController alloc] init];
    if (!wailscordAddPaymentPrivacyRules(controller)) { [controller release]; return nil; }
    [controller addContentRuleList:authorized->childRules];
    configuration.userContentController = controller;
    [controller release];
    [configuration setURLSchemeHandler:nil forURLScheme:@"wails"];
    WailscordPaymentPopupWindow *popup = [[WailscordPaymentPopupWindow alloc]
        initWithLease:authorized parent:webView configuration:configuration features:features];
    [authorized->popups addObject:popup];
    [popup show];
    WKWebView *child = popup.webView;
    [popup release];
    return child;
}
- (void)dealloc {
    _webView = nil;
    [self invalidateDocuments];
    [_documentObservers release];
    [_callWindows release];
    NSArray *keys = [_leases.allKeys copy];
    for (NSNumber *key in keys) [self revoke:key.unsignedLongLongValue];
    [keys release];
    for (NSNumber *key in _retired) wailscordPaymentSDKRelease(key.unsignedLongLongValue);
    [_retired release];
    [_original release];
    [_originalNavigation release];
    [_parentURL release];
    [_leases release];
    [super dealloc];
}
@end

@implementation WailscordPaymentPopupWindow
- (instancetype)initWithLease:(WailscordPaymentNativeLease *)lease parent:(WKWebView *)parent
               configuration:(WKWebViewConfiguration *)configuration features:(WKWindowFeatures *)features {
    self = [super init];
    if (self) {
        _lease = [lease retain];
        NSScreen *screen = parent.window.screen ?: NSScreen.mainScreen;
        NSRect visible = screen.visibleFrame;
        CGFloat width = MIN(visible.size.width, MAX(320, features.width ? features.width.doubleValue : 400));
        CGFloat height = MIN(visible.size.height, MAX(360, features.height ? features.height.doubleValue : 570));
        NSRect frame = NSMakeRect(NSMidX(parent.window.frame) - width / 2, NSMidY(parent.window.frame) - height / 2, width, height);
        frame.origin.x = MAX(NSMinX(visible), MIN(frame.origin.x, NSMaxX(visible) - width));
        frame.origin.y = MAX(NSMinY(visible), MIN(frame.origin.y, NSMaxY(visible) - height));
        NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable;
        if (!features.allowsResizing || features.allowsResizing.boolValue) style |= NSWindowStyleMaskResizable;
        _window = [[NSWindow alloc] initWithContentRect:frame styleMask:style backing:NSBackingStoreBuffered defer:NO];
        _window.releasedWhenClosed = NO;
        _window.title = @"Venmo";
        _window.delegate = self;
        _webView = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, width, height) configuration:configuration];
        _webView.UIDelegate = self;
        _webView.navigationDelegate = self;
        _webView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        _window.contentView = _webView;
    }
    return self;
}
- (WKWebView *)webView { return _webView; }
- (void)show { [_window makeKeyAndOrderFront:nil]; [_window makeFirstResponder:_webView]; }
- (void)close { [_window close]; }
- (void)windowWillClose:(NSNotification *)notification {
    [[self retain] autorelease];
    [_webView stopLoading];
    _webView.UIDelegate = nil;
    _webView.navigationDelegate = nil;
    [_lease->popups removeObject:self];
    [_lease release];
    _lease = nil;
}
- (void)webViewDidClose:(WKWebView *)webView { [self close]; }
- (WKWebView *)webView:(WKWebView *)webView createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features { return nil; }
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = action.request.URL;
    BOOL allowed = [_lease isAuthorized];
    if (action.targetFrame.isMainFrame || !action.targetFrame)
        allowed = allowed && wailscordPaymentPopupURLAllowed((char *)url.absoluteString.UTF8String, false);
    else allowed = allowed && ([url.scheme.lowercaseString isEqualToString:@"https"] || [url.absoluteString isEqualToString:@"about:blank"]);
    decisionHandler(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
    if (!allowed && (action.targetFrame.isMainFrame || ![_lease isAuthorized])) [self close];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)response
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
    BOOL allowed = [_lease isAuthorized] && response.canShowMIMEType;
    if (response.isForMainFrame)
        allowed = allowed && wailscordPaymentPopupURLAllowed((char *)response.response.URL.absoluteString.UTF8String, false);
    decisionHandler(allowed ? WKNavigationResponsePolicyAllow : WKNavigationResponsePolicyCancel);
    if (!allowed && response.isForMainFrame) [self close];
}
- (void)webView:(WKWebView *)webView requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
    initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type
    decisionHandler:(void (^)(WKPermissionDecision))decisionHandler API_AVAILABLE(macos(12.0)) { decisionHandler(WKPermissionDecisionDeny); }
- (void)dealloc {
    _window.delegate = nil;
    _webView.UIDelegate = nil;
    _webView.navigationDelegate = nil;
    [_lease release];
    [_window release];
    [_webView release];
    [super dealloc];
}
@end

bool wailscordPreparePaymentSDKNavigation(WKWebView *webView) {
    if (!webView || !webView.URL.scheme.length || !webView.URL.host.length) return false;
    WailscordPaymentPopupHost *host = objc_getAssociatedObject(webView, &wailscordPaymentPopupHostKey);
    if (host) return [host matchesWebView:webView parent:webView.URL];
    wailscordPrepareCallWindowRules();
    host = [[[WailscordPaymentPopupHost alloc] initWithWebView:webView] autorelease];
    objc_setAssociatedObject(webView, &wailscordPaymentPopupHostKey, host, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    webView.UIDelegate = host;
    webView.navigationDelegate = host;
    return true;
}

uint64_t wailscordPaymentSDKDocumentGeneration(WKWebView *webView) {
    WailscordPaymentPopupHost *host = objc_getAssociatedObject(webView, &wailscordPaymentPopupHostKey);
    return host && [host matchesWebView:webView parent:webView.URL] ? host.documentGeneration : 0;
}

bool wailscordPaymentSDKDocumentMatches(void *nativeWindow, uint64_t generation) {
    WKWebView *webView = wailscordPaymentPrivacyWebView(nativeWindow);
    return generation && generation == wailscordPaymentSDKDocumentGeneration(webView);
}

bool wailscordObservePaymentSDKDocument(void *nativeWindow, uint64_t generation, uintptr_t observer) {
    if (!observer || !wailscordPaymentSDKDocumentMatches(nativeWindow, generation)) return false;
    WKWebView *webView = wailscordPaymentPrivacyWebView(nativeWindow);
    WailscordPaymentPopupHost *host = objc_getAssociatedObject(webView, &wailscordPaymentPopupHostKey);
    [host observeDocument:observer];
    return true;
}

void wailscordReleasePaymentSDKDocument(uintptr_t observer) {
    @autoreleasepool { [[wailscordPaymentDocumentObservers objectForKey:@(observer)] releaseDocument:observer]; }
}

static WailscordPaymentPopupHost *wailscordPaymentSDKInstallationHost(NSWindow *window, WKWebView *webView,
    NSURL *parent, uint64_t generation, uintptr_t authorization) {
    if (!window || !webView || webView.window != window || !generation ||
        wailscordPaymentPrivacyWebView((void *)window) != webView || !wailscordPaymentSDKAuthorized(authorization)) return nil;
    WailscordPaymentPopupHost *host = objc_getAssociatedObject(webView, &wailscordPaymentPopupHostKey);
    return host && [host matchesWebView:webView parent:parent] && host.documentGeneration == generation ? host : nil;
}

void wailscordInstallPaymentSDKHost(void *nativeWindow, const char *url, const char *parentOrigin,
                                  const char *rules, const char *childRules, uint64_t generation, uintptr_t authorization) {
    @autoreleasepool {
        if (@available(macOS 26.0, *)) {
            NSWindow *window = (NSWindow *)nativeWindow;
            WKWebView *webView = wailscordPaymentPrivacyWebView(nativeWindow);
            NSURL *document = [NSURL URLWithString:[NSString stringWithUTF8String:url]];
            NSURL *parent = [NSURL URLWithString:[NSString stringWithUTF8String:parentOrigin]];
            if (!wailscordRestrictPaymentSDKBridge(nativeWindow) ||
                !wailscordPaymentSDKInstallationHost(window, webView, parent, generation, authorization)) {
                wailscordPaymentSDKInstalled(authorization, "payment SDK main web view or lease changed");
                return;
            }
            NSString *identifier = [NSString stringWithFormat:@"dev.wailscord.payment-lease-%lu", (unsigned long)authorization];
            NSString *source = [NSString stringWithUTF8String:rules];
            NSString *childSource = [NSString stringWithUTF8String:childRules];
            [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:identifier encodedContentRuleList:source
                completionHandler:^(WKContentRuleList *compiled, NSError *error) {
                    if (error || !compiled) {
                        [WKContentRuleListStore.defaultStore removeContentRuleListForIdentifier:identifier completionHandler:^(NSError *removeError) {}];
                        wailscordPaymentSDKInstalled(authorization, (char *)(error.localizedDescription ?: @"payment SDK isolation compilation failed").UTF8String);
                        return;
                    }
                    dispatch_async(dispatch_get_main_queue(), ^{
                        if (!wailscordPaymentSDKInstallationHost(window, webView, parent, generation, authorization)) {
                            [WKContentRuleListStore.defaultStore removeContentRuleListForIdentifier:identifier completionHandler:^(NSError *removeError) {}];
                            wailscordPaymentSDKInstalled(authorization, "payment SDK lease changed during isolation compilation");
                            return;
                        }
                        [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:[identifier stringByAppendingString:@"-child"]
                            encodedContentRuleList:childSource completionHandler:^(WKContentRuleList *child, NSError *childError) {
                                [WKContentRuleListStore.defaultStore removeContentRuleListForIdentifier:identifier completionHandler:^(NSError *removeError) {}];
                                [WKContentRuleListStore.defaultStore removeContentRuleListForIdentifier:[identifier stringByAppendingString:@"-child"] completionHandler:^(NSError *removeError) {}];
                                dispatch_async(dispatch_get_main_queue(), ^{
                                    WailscordPaymentPopupHost *host = wailscordPaymentSDKInstallationHost(window, webView, parent, generation, authorization);
                                    if (childError || !child || !host) {
                                        wailscordPaymentSDKInstalled(authorization, (char *)(childError.localizedDescription ?: @"payment SDK lease changed during isolation installation").UTF8String);
                                        return;
                                    }
                                    if (!wailscordPaymentNativeHosts) wailscordPaymentNativeHosts = [[NSMapTable strongToWeakObjectsMapTable] retain];
                                    WailscordPaymentNativeLease *lease = [[WailscordPaymentNativeLease alloc] init];
                                    lease->authorization = authorization;
                                    lease->documentURL = [document copy];
                                    lease->isolationRules = [compiled retain];
                                    lease->childRules = [child retain];
                                    [host addLease:lease];
                                    [lease release];
                                    wailscordPaymentSDKInstalled(authorization, "");
                                });
                            }];
                    });
                }];
            return;
        }
        wailscordPaymentSDKInstalled(authorization, "payment SDK frame filtering requires macOS 26 or later");
    }
}

bool wailscordConfigurePaymentSDKPopup(uintptr_t authorization) {
    @autoreleasepool { return [wailscordPaymentNativeHosts objectForKey:@(authorization)] &&
        [[wailscordPaymentNativeHosts objectForKey:@(authorization)] configure:authorization]; }
}

void wailscordRevokePaymentSDKHost(uintptr_t authorization) {
    @autoreleasepool { [[wailscordPaymentNativeHosts objectForKey:@(authorization)] revoke:authorization]; }
}
