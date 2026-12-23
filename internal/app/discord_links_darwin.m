#import <AppKit/AppKit.h>
#import <CoreServices/CoreServices.h>
#include <stdbool.h>

static NSString *const discordScheme = @"discord";

static bool isApp(NSURL *app, NSString *identifier) {
    NSString *other = app == nil ? nil : [NSBundle bundleWithURL:app].bundleIdentifier;
    return other != nil && [other caseInsensitiveCompare:identifier] == NSOrderedSame;
}

static bool openWith(NSString *identifier) {
    return LSSetDefaultHandlerForURLScheme((__bridge CFStringRef)discordScheme, (__bridge CFStringRef)identifier) == noErr;
}

bool wailscordClaimDiscordLinks(bool claim) {
    @autoreleasepool {
        NSString *own = NSBundle.mainBundle.bundleIdentifier;
        if (own == nil) return !claim;
        NSURL *link = [NSURL URLWithString:@"discord://-/"];
        NSWorkspace *workspace = NSWorkspace.sharedWorkspace;
        if (isApp([workspace URLForApplicationToOpenURL:link], own) == claim) return true;
        if (claim) return openWith(own);
        for (NSURL *app in [workspace URLsForApplicationsToOpenURL:link]) {
            NSString *other = [NSBundle bundleWithURL:app].bundleIdentifier;
            if (other != nil && !isApp(app, own)) return openWith(other);
        }
        return true;
    }
}
