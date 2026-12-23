#import <AppKit/AppKit.h>
#import <stdatomic.h>
#import <stdbool.h>

static atomic_bool openedAtLogin;

__attribute__((constructor)) static void watchLaunch(void) {
    @autoreleasepool {
        [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidFinishLaunchingNotification object:nil queue:nil
                                                    usingBlock:^(NSNotification *note) {
            NSAppleEventDescriptor *event = NSAppleEventManager.sharedAppleEventManager.currentAppleEvent;
            if (event.eventID != kAEOpenApplication) return;
            OSType reason = [event paramDescriptorForKeyword:keyAEPropData].enumCodeValue;
            atomic_store(&openedAtLogin, reason == keyAELaunchedAsLogInItem);
        }];
    }
}

bool wailscordOpenedAtLogin(void) { return atomic_load(&openedAtLogin); }
