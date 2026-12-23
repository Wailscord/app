#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <dispatch/dispatch.h>
#import <objc/runtime.h>
#import <CommonCrypto/CommonDigest.h>
#include <stdint.h>
#include <string.h>
#import "_cgo_export.h"

extern bool wailscordPreparePaymentSDKNavigation(WKWebView *webView);
extern uint64_t wailscordPaymentSDKDocumentGeneration(WKWebView *webView);

static WKContentRuleList *wailscordPaymentRules;
static char wailscordPaymentBridgeGuardKey;

static BOOL wailscordKnownWailsPageWorldScript(WKUserScript *script) {
    static const unsigned char expected[CC_SHA256_DIGEST_LENGTH] = {
        0x93, 0x43, 0x95, 0x22, 0x3c, 0x1c, 0xf1, 0xa5,
        0xca, 0xf0, 0x70, 0x33, 0x4d, 0x64, 0xb6, 0x0c,
        0x06, 0xce, 0x00, 0x2b, 0xd5, 0x99, 0x64, 0x6f,
        0x44, 0x29, 0x8d, 0x1b, 0xc7, 0x89, 0x1e, 0xac
    };
    const char *source = script.source.UTF8String;
    if (!source) return NO;
    size_t length = strlen(source);
    if (length > UINT32_MAX) return NO;
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(source, (CC_LONG)length, digest);
    return memcmp(digest, expected, sizeof(expected)) == 0;
}

static NSInteger wailscordBridgePort(NSURL *url) {
    if (url.port) return url.port.integerValue;
    if ([url.scheme.lowercaseString isEqualToString:@"https"]) return 443;
    if ([url.scheme.lowercaseString isEqualToString:@"http"]) return 80;
    return 0;
}

static BOOL wailscordBridgeSameOrigin(NSURL *first, NSURL *second) {
    return first.scheme.length && first.host.length && second.scheme.length && second.host.length &&
        [first.scheme.lowercaseString isEqualToString:second.scheme.lowercaseString] &&
        [first.host.lowercaseString isEqualToString:second.host.lowercaseString] &&
        wailscordBridgePort(first) == wailscordBridgePort(second);
}

@interface WailscordPaymentBridgeGuard : NSObject <WKScriptMessageHandler> {
    WKWebView *_webView;
    NSURL *_document;
    id<WKScriptMessageHandler> _original;
}
- (instancetype)initWithWebView:(WKWebView *)webView original:(id<WKScriptMessageHandler>)original;
- (BOOL)matchesWebView:(WKWebView *)webView;
@end

@implementation WailscordPaymentBridgeGuard
- (instancetype)initWithWebView:(WKWebView *)webView original:(id<WKScriptMessageHandler>)original {
    self = [super init];
    if (self) {
        _webView = webView;
        _document = [webView.URL copy];
        _original = [original retain];
    }
    return self;
}
- (BOOL)matchesWebView:(WKWebView *)webView {
    return webView == _webView && wailscordBridgeSameOrigin(_document, webView.URL);
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![self matchesWebView:message.webView] || !message.frameInfo.isMainFrame ||
        message.frameInfo.webView != _webView || !wailscordBridgeSameOrigin(_document, message.frameInfo.request.URL)) return;
    [_original userContentController:controller didReceiveScriptMessage:message];
}
- (void)dealloc {
    [_document release];
    [_original release];
    [super dealloc];
}
@end

void wailscordCompilePaymentPrivacy(const char *rules, size_t length, const char *identifier, uintptr_t handle) {
    @autoreleasepool {
        if (@available(macOS 10.13, *)) {
            NSString *source = [[[NSString alloc] initWithBytes:rules length:length
                                                     encoding:NSUTF8StringEncoding] autorelease];
            NSString *name = [NSString stringWithUTF8String:identifier];
            [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:name
                encodedContentRuleList:source
                completionHandler:^(WKContentRuleList *compiled, NSError *error) {
                    dispatch_async(dispatch_get_main_queue(), ^{
                        if (error || !compiled) {
                            NSString *message = error.localizedDescription ?: @"payment SDK privacy rule compilation failed";
                            wailscordPaymentPrivacyCompiled(handle, (char *)message.UTF8String);
                            return;
                        }
                        wailscordPaymentRules = [compiled retain];
                        wailscordPaymentPrivacyCompiled(handle, "");
                    });
                }];
            return;
        }
        wailscordPaymentPrivacyCompiled(handle, "payment SDK privacy filtering requires macOS 10.13 or later");
    }
}

static WKWebView *wailscordPaymentWebView(NSView *view) {
    if ([view isKindOfClass:WKWebView.class]) return (WKWebView *)view;
    for (NSView *child in view.subviews) {
        WKWebView *webView = wailscordPaymentWebView(child);
        if (webView) return webView;
    }
    return nil;
}

WKWebView *wailscordPaymentPrivacyWebView(void *nativeWindow) {
    if (!nativeWindow) return nil;
    NSWindow *window = (NSWindow *)nativeWindow;
    WKWebView *webView = wailscordPaymentWebView(window.contentView);
    return webView.window == window ? webView : nil;
}

bool wailscordAddPaymentPrivacyRules(WKUserContentController *controller) {
    if (@available(macOS 10.13, *)) {
        if (!controller || !wailscordPaymentRules) return false;
        [controller addContentRuleList:wailscordPaymentRules];
        return true;
    }
    return false;
}

bool wailscordRestrictPaymentSDKBridge(void *nativeWindow) {
    @autoreleasepool {
        WKWebView *webView = wailscordPaymentPrivacyWebView(nativeWindow);
        if (!webView || !webView.URL.scheme.length || !webView.URL.host.length) return false;
        WKUserContentController *controller = webView.configuration.userContentController;
        WailscordPaymentBridgeGuard *guard = objc_getAssociatedObject(webView, &wailscordPaymentBridgeGuardKey);
        if (guard && ![guard matchesWebView:webView]) return false;
        id original = webView.UIDelegate;
        if (!guard && ![original conformsToProtocol:@protocol(WKScriptMessageHandler)]) return false;

        NSMutableArray<WKUserScript *> *scripts = [NSMutableArray array];
        for (WKUserScript *script in controller.userScripts) {
            if (script.isForMainFrameOnly) {
                [scripts addObject:script];
                continue;
            }
            if (!wailscordKnownWailsPageWorldScript(script)) return false;
            WKUserScript *mainScript = [[WKUserScript alloc] initWithSource:script.source
                injectionTime:script.injectionTime forMainFrameOnly:YES];
            [scripts addObject:mainScript];
            [mainScript release];
        }
        if (!guard) {
            guard = [[[WailscordPaymentBridgeGuard alloc] initWithWebView:webView original:original] autorelease];
            objc_setAssociatedObject(webView, &wailscordPaymentBridgeGuardKey, guard, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        }
        [controller removeScriptMessageHandlerForName:@"external"];
        [controller addScriptMessageHandler:guard name:@"external"];
        [controller removeAllUserScripts];
        for (WKUserScript *script in scripts) [controller addUserScript:script];
        return wailscordPreparePaymentSDKNavigation(webView);
    }
}

void wailscordReadPaymentSDKParentOrigin(void *nativeWindow, uintptr_t handle) {
    @autoreleasepool {
        if (!wailscordRestrictPaymentSDKBridge(nativeWindow)) {
            wailscordPaymentSDKParentOriginRead(handle, "", "", "payment SDK bridge isolation could not attach to the main web view", 0, false);
            return;
        }
        if (@available(macOS 26.0, *)) {
            NSWindow *window = (NSWindow *)nativeWindow;
            WKWebView *webView = wailscordPaymentPrivacyWebView(nativeWindow);
            NSURL *document = webView.URL;
            uint64_t generation = wailscordPaymentSDKDocumentGeneration(webView);
            if (!webView || !document.scheme.length || !document.host.length || !generation) {
                wailscordPaymentSDKParentOriginRead(handle, "", "", "payment SDK main document is unavailable", 0, false);
                return;
            }
            [webView evaluateJavaScript:@"globalThis.origin" inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
                completionHandler:^(id origin, NSError *error) {
                    if (error || ![origin isKindOfClass:NSString.class] ||
                        wailscordPaymentPrivacyWebView((void *)window) != webView ||
                        !wailscordBridgeSameOrigin(document, webView.URL) ||
                        generation != wailscordPaymentSDKDocumentGeneration(webView)) {
                        wailscordPaymentSDKParentOriginRead(handle, "", "", "payment SDK parent document changed or origin lookup failed", 0, false);
                        return;
                    }
                    wailscordPaymentSDKParentOriginRead(handle, (char *)[origin UTF8String], (char *)document.absoluteString.UTF8String, "", generation, false);
                }];
            return;
        }
        wailscordPaymentSDKParentOriginRead(handle, "", "", "", 0, true);
    }
}

bool wailscordAttachPaymentPrivacy(void *nativeWindow) {
    @autoreleasepool {
        WKWebView *webView = wailscordPaymentPrivacyWebView(nativeWindow);
        return webView && wailscordAddPaymentPrivacyRules(webView.configuration.userContentController);
    }
}
