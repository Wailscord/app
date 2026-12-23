package state

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"
)

const threadMembersReady = `{
	"user":{"id":"1","username":"me"},
	"guilds":[{"id":"10","roles":[{"id":"10","permissions":"66560"}],
		"members":[{"user_id":"1","roles":[]}],"channels":[{"id":"11","type":0}],
		"threads":[{"id":"15","type":12,"parent_id":"11","member_count":2,
			"member_ids_preview":["1","2"],"member":{"id":"15","user_id":"1","flags":0}}]},
		{"id":"20","channels":[]}]
}`

func checkThreadMembership(t *testing.T, s *State, member bool, count int) {
	t.Helper()
	ch, ok := s.Channel(15)
	if !ok {
		t.Fatal("Channel(15) not found")
	}
	var got struct {
		Member      *struct{} `json:"member"`
		MemberCount int       `json:"member_count"`
	}
	if err := json.Unmarshal(ch.Raw, &got); err != nil {
		t.Fatal(err)
	}
	if (got.Member != nil) != member || got.MemberCount != count {
		t.Fatalf("Channel(15) membership, count = %t, %d; want %t, %d", got.Member != nil, got.MemberCount, member, count)
	}
}

func TestThreadMembersUpdateGuildScope(t *testing.T) {
	s := New()
	apply(t, s, "READY", threadMembersReady)
	remove := `{"id":"15","guild_id":"%s","member_count":1,"removed_member_ids":["1"]}`
	apply(t, s, "THREAD_MEMBERS_UPDATE", fmt.Sprintf(remove, "20"))
	checkThreadMembership(t, s, true, 2)
	apply(t, s, "THREAD_MEMBERS_UPDATE", fmt.Sprintf(remove, "10"))
	checkThreadMembership(t, s, false, 1)

	add := `{"id":"15","guild_id":"%s","member_count":2,"added_members":[
		{"id":"15","user_id":"1","flags":0,"member":{"user":{"id":"1","username":"joined"},"roles":[]}},
		{"id":"15","user_id":"9","member":{"user":{"id":"9","username":"guest"},"roles":[]}}
	]}`
	apply(t, s, "THREAD_MEMBERS_UPDATE", fmt.Sprintf(add, "20"))
	checkThreadMembership(t, s, false, 1)
	if user, _ := s.User(1); user.Username != "me" {
		t.Fatalf("User(1).Username = %q; want me", user.Username)
	}
	if _, ok := s.User(9); ok {
		t.Fatal("foreign thread update cached User(9)")
	}
	apply(t, s, "THREAD_MEMBERS_UPDATE", fmt.Sprintf(add, "10"))
	checkThreadMembership(t, s, true, 2)
	if member, ok := s.Member(10, 9); !ok || member.UserID != 9 {
		t.Fatalf("Member(10, 9) = %v, %t; want user 9", member, ok)
	}
}

func TestThreadMembersUpdatePreviewRemoval(t *testing.T) {
	for _, tc := range []struct {
		name    string
		event   string
		preview []string
		joined  bool
		count   int
	}{
		{"another member", `{"id":"15","guild_id":"10","member_count":1,"removed_member_ids":["2"]}`, []string{"1"}, true, 1},
		{"self", `{"id":"15","guild_id":"10","member_count":1,"removed_member_ids":["1"]}`, []string{"2"}, false, 1},
		{"every member", `{"id":"15","guild_id":"10","member_count":0,"removed_member_ids":["1","2"]}`, []string{}, false, 0},
		{"duplicate and unknown IDs", `{"id":"15","guild_id":"10","member_count":1,"removed_member_ids":["2","2","9"]}`, []string{"1"}, true, 1},
		{"explicit replacement", `{"id":"15","guild_id":"10","member_count":1,"member_ids_preview":["3"],"removed_member_ids":["2"]}`, []string{"3"}, true, 1},
		{"explicit empty preview", `{"id":"15","guild_id":"10","member_count":1,"member_ids_preview":[],"removed_member_ids":["2"]}`, []string{}, true, 1},
		{"foreign guild", `{"id":"15","guild_id":"20","member_count":1,"removed_member_ids":["2"]}`, []string{"1", "2"}, true, 2},
		{"count only", `{"id":"15","guild_id":"10","member_count":3}`, []string{"1", "2"}, true, 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := New()
			apply(t, s, "READY", threadMembersReady)
			apply(t, s, "THREAD_MEMBERS_UPDATE", tc.event)
			checkThreadMembership(t, s, tc.joined, tc.count)
			ch, _ := s.Channel(15)
			var got struct {
				Preview []string `json:"member_ids_preview"`
			}
			if err := json.Unmarshal(ch.Raw, &got); err != nil {
				t.Fatal(err)
			}
			if got.Preview == nil || !slices.Equal(got.Preview, tc.preview) {
				t.Fatalf("cached preview = %v; want %v", got.Preview, tc.preview)
			}
		})
	}
}

func TestThreadMemberListGuildScope(t *testing.T) {
	for _, tc := range []struct {
		name   string
		guild  string
		thread string
		valid  bool
	}{
		{"matching thread", "10", "15", true},
		{"foreign guild", "20", "15", false},
		{"ordinary channel", "10", "11", false},
		{"missing thread", "10", "99", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := New()
			apply(t, s, "READY", threadMembersReady)
			apply(t, s, "THREAD_MEMBER_LIST_UPDATE", fmt.Sprintf(`{
				"guild_id":"%s","thread_id":"%s","members":[{"user_id":"9",
					"member":{"user":{"id":"9","username":"guest"},"roles":[]},
					"presence":{"user":{"id":"9"},"status":"online"}}]
			}`, tc.guild, tc.thread))
			user, ok := s.User(9)
			if ok != tc.valid || ok && user.Username != "guest" {
				t.Fatalf("User(9) = %v, %t; want present %t", user, ok, tc.valid)
			}
			_, member := s.Member(10, 9)
			if member != tc.valid {
				t.Fatalf("Member(10, 9) found = %t; want %t", member, tc.valid)
			}
			if _, foreign := s.Member(20, 9); foreign {
				t.Fatal("thread list cached Member(20, 9)")
			}
		})
	}
}
