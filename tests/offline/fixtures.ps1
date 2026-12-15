param([Parameter(Mandatory=$true)][string]$OutputDir)
# Generate anonymous, repeatable input using only Windows fonts and desktop speech.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$OutputDir = (Resolve-Path -LiteralPath $OutputDir).Path
function New-NoticeFixture([string]$Name, [string[]]$Lines, [int]$Size = 32, [switch]$Dark, [int]$Height = 0) {
    $lineHeight = [int]($Size * 1.95)
    $canvas = [Drawing.Bitmap]::new(26 * $Size, [Math]::Max($Height, 60 + $lineHeight * $Lines.Count))
    $graphics = [Drawing.Graphics]::FromImage($canvas)
    $font = [Drawing.Font]::new('Microsoft YaHei', $Size, [Drawing.GraphicsUnit]::Pixel)
    try {
        $ink = if ($Dark) { [Drawing.Brushes]::WhiteSmoke } else { [Drawing.Brushes]::Black }
        $graphics.Clear($(if ($Dark) { [Drawing.Color]::FromArgb(29,31,34) } else { [Drawing.Color]::White }))
        $graphics.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $y = 24
        foreach ($line in $Lines) {
            $x = 24
            foreach ($cell in $line.Split('|')) {
                $graphics.DrawString($cell, $font, $ink, $x, $y)
                $x += $Size * 9
            }
            $y += $lineHeight
        }
        $canvas.Save((Join-Path $OutputDir "$Name.png"), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $font.Dispose()
        $graphics.Dispose()
        $canvas.Dispose()
    }
}
New-NoticeFixture 'card' @('会议通知','会议主题：产品评审','日期：2026年12月16日','开始时间：下午两点半','结束时间：四点','会议地点：主楼302','备注：带好电脑')
New-NoticeFixture 'table' @('课程表','12月17日 星期四','时间|课程|教室','08:30-09:30|高等数学|教三201','10:00-11:30|大学英语|主楼302')
New-NoticeFixture 'dark' @('班级通知群','今天 09:18','明天晚上七点在图书馆三楼自习','请带好学生证','收到') -Dark
New-NoticeFixture 'small' @('事项：提交实验报告','截止时间：12月18日 23:59','要求：上传电子版') -Size 18
New-NoticeFixture 'chat' @('10:36  5G  88%','项目讨论群','今天 09:18','明天下午三点到五点在会议室开会','带上电脑','阅读 125')
New-NoticeFixture 'order' @('订单已完成','支付时间：2026-12-15 14:30','实付金额：35.80元','感谢惠顾')
New-NoticeFixture 'files' @('名称|修改日期|类型','课程表.pdf|2026/12/16 10:00|PDF 文档','实验报告.docx|2026/12/17 09:00|Word 文档')
New-NoticeFixture 'cancel' @('通知','原定明天下午三点的例会已取消','请大家不用到场')
New-NoticeFixture 'code' @('驿站取件通知','取件码：8-1234','请于明天18:00前取件','地址：南门快递站')
New-NoticeFixture 'long' (@('课程安排','明天','09:00-10:00 早会 主楼201') + @('') * 34 + @('19:00-20:30 晚自习 教三302'))
New-NoticeFixture 'blank' @('','')
New-NoticeFixture 'flight' @('行程提醒','航班：CA1234','起飞时间：12月22日 14:30','出发地点：首都机场T3','请提前两小时到达机场')
New-NoticeFixture 'booking' @('预约成功','项目：体检','预约时间：12月21日 08:30','地点：门诊楼二层','请带上身份证')
New-NoticeFixture 'message' @('天气预报','明天 08:00 小雨','明天 14:00 多云','最高气温 6℃')
New-NoticeFixture 'package' @('取件提醒','取件码：8-1234','请于12月16日18:00前取件','地址：南门快递站')
$voice = New-Object -ComObject SAPI.SpVoice
$zh = $voice.GetVoices('Language=804')
if (!$zh.Count) { throw 'Install a Windows desktop Mandarin voice to generate audio fixtures.' }
$voice.Voice = $zh.Item(0)
function New-VoiceFixture([string]$Name, [string]$Text, [int]$Rate = 0) {
    $stream = New-Object -ComObject SAPI.SpFileStream
    $stream.Format.Type = 18 # 16 kHz mono 16-bit PCM
    $stream.Open((Join-Path $OutputDir "$Name.wav"), 3, $false)
    try {
        $voice.AudioOutputStream = $stream
        $voice.Rate = $Rate
        [void]$voice.Speak($Text)
    } finally { $stream.Close() }
}
New-VoiceFixture 'meeting' '明天下午三点半在会议室开会。'
New-VoiceFixture 'parcel' '今天晚上七点提醒我取快递。' 2
New-VoiceFixture 'water' '半个小时以后提醒我喝水。'
New-VoiceFixture 'call' '过十五分钟提醒我给妈妈打电话。'
New-VoiceFixture 'report' '周五下午五点前提交实验报告。'
New-VoiceFixture 'morning' '明早七点一刻提醒我起床。' -1
New-VoiceFixture 'date' '十二月二十号上午九点去图书馆还书。'
New-VoiceFixture 'two' '明天早上八点吃早餐，晚上七点去跑步。'
New-VoiceFixture 'ask' '我明天下午有什么安排？'
New-VoiceFixture 'weekday' '后天是星期几？'
New-VoiceFixture 'refuse' '明天下午两点开会，先不要添加日程。'
New-VoiceFixture 'cancelled' '明天上午九点的组会取消了。'
New-VoiceFixture 'math' '二十五加上三十六是多少？'
New-VoiceFixture 'repeat' '每天晚上十点提醒我睡觉。'
New-VoiceFixture 'classroom' '大学英语在哪个教室？'
New-VoiceFixture 'short' '明早八点跑步。' 3
New-VoiceFixture 'interval' '一个半小时后提醒我出门。'
New-VoiceFixture 'unit' '九十分钟是几小时？'
New-VoiceFixture 'free' '明天下午哪些时间有空？'
$python = Join-Path $env:PA_SHARED_DIR '.media-env/python.exe'
$ffmpeg = Join-Path $env:PA_SHARED_DIR 'ffmpeg.exe'
if (!(Test-Path -LiteralPath $ffmpeg -PathType Leaf)) {
    # Base64 avoids lossy OEM-codepage conversion of Chinese paths in Windows PowerShell.
    $encoded = & $python -I -B -c 'import base64,imageio_ffmpeg;print(base64.b64encode(imageio_ffmpeg.get_ffmpeg_exe().encode()).decode())'
    if ($LASTEXITCODE) { throw 'Missing local ffmpeg' }
    $ffmpeg = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded))
}
& $ffmpeg -v error -y -i "$OutputDir/parcel.wav" -af volume=0.10 -c:a libopus "$OutputDir/quiet.webm"
if ($LASTEXITCODE) { throw 'Unable to encode WebM' }
& $ffmpeg -v error -y -f lavfi -i 'anullsrc=r=16000:cl=mono' -t 2 "$OutputDir/silence.wav"
if ($LASTEXITCODE) { throw 'Unable to generate silence' }
& $ffmpeg -v error -y -f lavfi -i 'anoisesrc=d=3:c=white:r=16000:a=0.01:s=42' "$OutputDir/noise.wav"
if ($LASTEXITCODE) { throw 'Unable to generate noise' }
& $ffmpeg -v error -y -i "$OutputDir/water.wav" -i "$OutputDir/noise.wav" -filter_complex 'amix=inputs=2:duration=first:normalize=0' "$OutputDir/noisy-speech.wav"
if ($LASTEXITCODE) { throw 'Unable to mix voice with background noise' }

# Optional long-recording test. Reuse five existing files, separated by 3 s
# of silence so that we exercise the long audio split without using a mic.
@'
import pathlib, sys, wave
root = pathlib.Path(sys.argv[1])
with wave.open(str(root / 'agenda.wav'), 'wb') as output:
    output.setparams((1, 2, 16000, 0, 'NONE', 'not compressed'))
    for index, name in enumerate(['morning', 'parcel', 'meeting', 'report', 'date']):
        with wave.open(str(root / (name + '.wav')), 'rb') as clip:
            assert clip.getparams()[:3] == (1, 2, 16000)
            if index:
                output.writeframes(bytes(3 * 16000 * 2))
            output.writeframes(clip.readframes(clip.getnframes()))
'@ | & $python -I -B -X utf8 - $OutputDir
if ($LASTEXITCODE) { throw 'Unable to generate long recording' }
