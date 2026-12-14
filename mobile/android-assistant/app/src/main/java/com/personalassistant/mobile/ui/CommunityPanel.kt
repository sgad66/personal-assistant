package com.personalassistant.mobile.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.personalassistant.mobile.data.*
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive

@Composable
fun CommunityPanel(vm: MainViewModel, state: AppUiState, friends: Boolean) {
    if (!state.pairing.isPaired) {
        Text("请先配对电脑。好友沿用电脑身份和联系人，社群与电脑上的本地帖子共用。")
        return
    }
    val scope = rememberCoroutineScope()
    val session = remember(state.pairing.deviceId) { Remote(vm, scope) }
    var peer by remember { mutableStateOf("") }
    val operation = if (friends) "friends" else "forum"
    LaunchedEffect(session, peer) { session.call(operation, peer) }
    RemoteStatus(session)
    OutlinedButton(enabled = !session.busy, onClick = { session.call(operation, peer) }) { Text("刷新") }
    if (friends) {
        val contacts = session.items.rows("friends")
        val name = contacts.firstOrNull { it.str("id") == peer }?.str("name").orEmpty()
        if (peer.isEmpty()) {
            var card by remember { mutableStateOf("") }
            var adding by remember { mutableStateOf(false) }
            if (!session.items.flag("online")) Text("请在电脑开启好友互联后收发消息。")
            TextButton(onClick = { adding = !adding }) { Text(if (adding) "收起" else "＋ 添加好友") }
            if (adding) {
                Field("粘贴好友名片", card, false) { card = it }
                Button(enabled = card.isNotBlank(), onClick = {
                    session.approve("将此名片添加到电脑好友列表？") {
                        session.call("friendAdd", text = card.trim(), confirmed = true)
                    }
                }) { Text("添加到好友") }
                androidx.compose.foundation.text.selection.SelectionContainer { Text(session.items.str("card")) }
            }
            if (contacts.isEmpty()) Text("还没有联系人")
            contacts.forEach { friend ->
                val unread = friend.str("unread").toIntOrNull() ?: 0
                OutlinedButton(enabled = !session.busy, modifier = Modifier.fillMaxWidth(), onClick = { peer = friend.str("id") }) {
                    Text(friend.str("name") + if (unread > 0) " · $unread 条未读" else "")
                }
            }
        } else {
            var text by remember(peer) { mutableStateOf("") }
            TextButton(enabled = !session.busy, onClick = { peer = "" }) { Text("‹ 好友列表") }
            Text(name, style = MaterialTheme.typography.titleLarge)
            session.items.rows("history").forEach { item ->
                val speaker = if (item.flag("incoming")) name else "我"
                Text(speaker + (if (item.flag("pending")) " · 待发送" else ""), style = MaterialTheme.typography.labelSmall)
                Text(item.str("text"))
            }
            Field("文字消息", text, false) { text = it.take(4000) }
            Button(enabled = text.isNotBlank() && !session.busy, onClick = {
                session.approve("用电脑身份发送给 $name？\n$text") {
                    session.call("chat", peer, text, confirmed = true) {
                        session.items = it
                        if (it.str("notice").isBlank()) text = ""
                    }
                }
            }) { Text("发送") }
        }
    } else {
        Text("电脑本地社群", style = MaterialTheme.typography.titleMedium)
        var title by remember { mutableStateOf("") }
        var body by remember { mutableStateOf("") }
        var writing by remember { mutableStateOf(false) }
        var search by remember { mutableStateOf("") }
        var savedOnly by remember { mutableStateOf(false) }
        val categories = session.items["categories"]?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty()
        var category by remember { mutableStateOf("") }
        Row {
            TextButton(onClick = { writing = !writing }) { Text(if (writing) "收起编辑" else "＋ 写帖子") }
            TextButton(onClick = { savedOnly = !savedOnly }) { Text(if (savedOnly) "看全部" else "我的收藏") }
        }
        if (writing) {
            var choosing by remember { mutableStateOf(false) }
            Box {
                OutlinedButton(onClick = { choosing = true }) { Text(category.ifEmpty { "选择发帖分类" }) }
                DropdownMenu(choosing, { choosing = false }) {
                    categories.forEach { label ->
                        DropdownMenuItem(text = { Text(label) }, onClick = { category = label; choosing = false })
                    }
                }
            }
            Field("标题", title) { title = it.take(100) }
            Field("正文", body, false) { body = it.take(10000) }
            Button(enabled = category in categories && title.isNotBlank() && body.isNotBlank() && !session.busy, onClick = {
                session.approve("发布到这台电脑的本地社群「$category」？\n$title") {
                    session.call("publish", id = category, text = body, option = title, confirmed = true) {
                        session.items = it
                        if (it.str("notice").isEmpty()) { writing = false; body = ""; title = "" }
                    }
                }
            }) { Text("发布") }
        }
        Field("搜索标题或正文", search) { search = it }
        session.items.rows("posts").filter { (!savedOnly || it.flag("bookmarked")) &&
            (it.str("title") + it.str("body")).contains(search, true) }.forEach { post ->
            val id = post.str("id")
            key(id) {
                var expanded by remember { mutableStateOf(false) }
                var comment by remember { mutableStateOf("") }
                HorizontalDivider()
                Text(post.str("title"), style = MaterialTheme.typography.titleMedium)
                Text(post.str("author") + " · " + post.str("category"), style = MaterialTheme.typography.labelSmall)
                Text(post.str("body"), maxLines = if (expanded) Int.MAX_VALUE else 3)
                Row {
                    TextButton(onClick = { session.call("like", id, confirmed = true) }) {
                        Text((if (post.flag("liked")) "已赞 " else "赞 ") + post.str("likes"))
                    }
                    TextButton(onClick = { session.call("bookmark", id, confirmed = true) }) {
                        Text(if (post.flag("bookmarked")) "已收藏" else "收藏")
                    }
                    TextButton(onClick = { expanded = !expanded }) {
                        Text(if (expanded) "收起" else "展开 · ${post.rows("comments").size} 条评论")
                    }
                }
                if (expanded) {
                    post.rows("comments").forEach { Text(it.str("author") + " · " + it.str("body")) }
                    Field("写评论", comment) { comment = it.take(1000) }
                    Button(enabled = !session.busy && comment.isNotBlank(), onClick = {
                        session.approve("发布此评论？\n$comment") {
                            session.call("comment", id, comment, confirmed = true) {
                                session.items = it
                                if (it.str("notice").isEmpty()) comment = ""
                            }
                        }
                    }) { Text("评论") }
                }
            }
        }
    }
}
